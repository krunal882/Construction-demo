import { basename, dirname } from "node:path";
import type { RequestHandler } from "express";
import { z } from "zod";
import { HttpError } from "../middleware/error.middleware";
import {
  Document,
  documentCategories,
  documentResources,
} from "../models/document.model";
import { User } from "../models/user.model";
import { UserRole } from "../types/auth";
import {
  listQuery,
  objectId,
  pageInfo,
  searchPattern,
} from "../utils/validation";
import {
  actorOf,
  requireProject,
  withProjectWrite,
  workScope,
} from "../services/project-access.service";
import {
  canDeleteDocument,
  checkDocumentParent,
  documentScope,
} from "../services/document-access.service";
import {
  removeUpload,
  storeUpload,
  uploadPath,
  validateFile,
} from "../services/document-storage.service";
import { recordActivity } from "../services/activity.service";
import { publishChange } from "../services/realtime.service";
import type { Environment } from "../config/env";

const parent = {
  resourceType: z.enum(documentResources).optional(),
  resourceId: objectId.optional(),
};
const fields = z
  .strictObject({
    projectId: objectId,
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).optional(),
    category: z.enum(documentCategories),
    ...parent,
  })
  .refine((value) => {
    if (value.category === "task_attachment")
      return value.resourceType === "task" && !!value.resourceId;
    if (value.category === "invoice")
      return value.resourceType === "invoice" && !!value.resourceId;
    return !value.resourceType && !value.resourceId;
  }, "Select a matching document category and attachment resource");
const query = z.strictObject({
  search: listQuery.search,
  page: listQuery.page,
  limit: listQuery.limit,
  order: listQuery.order.default("desc"),
  projectId: objectId.optional(),
  category: z.enum(documentCategories).optional(),
  ...parent,
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
const idParams = z.strictObject({ id: objectId });

type DocumentRow = Awaited<ReturnType<typeof Document.find>>[number];
function present(
  document: DocumentRow,
  projectName: string | undefined,
  uploader: string | undefined,
  canDelete: boolean,
) {
  const {
    _id,
    projectId,
    uploadedBy,
    title,
    description,
    category,
    originalName,
    mimeType,
    size,
    resourceType,
    resourceId,
    createdAt,
    updatedAt,
  } = document;
  return {
    id: _id,
    projectId,
    projectName,
    uploadedBy,
    uploader,
    title,
    description,
    category,
    originalName,
    mimeType,
    size,
    resourceType,
    resourceId,
    createdAt,
    updatedAt,
    canDelete,
  };
}

export const listDocuments: RequestHandler = async (req, res) => {
  const { search, page, limit, order, projectId, from, to, ...filters } =
    query.parse(req.query);
  const actor = actorOf(req);
  const access = await documentScope(actor, projectId);
  const filter = {
    $and: [
      access.filter,
      {
        ...filters,
        ...(search
          ? {
              $or: [
                { title: searchPattern(search) },
                { originalName: searchPattern(search) },
              ],
            }
          : {}),
        ...(from || to
          ? {
              createdAt: {
                ...(from ? { $gte: new Date(from) } : {}),
                ...(to ? { $lte: new Date(to + "T23:59:59.999Z") } : {}),
              },
            }
          : {}),
      },
    ],
  };
  const [documents, total] = await Promise.all([
    Document.find(filter)
      .sort({ createdAt: order, _id: order })
      .skip((page - 1) * limit)
      .limit(limit),
    Document.countDocuments(filter),
  ]);
  const projectNames = new Map(
    access.projects.map((project) => [String(project._id), project.name]),
  );
  const users = await User.find({
    _id: { $in: documents.map((document) => document.uploadedBy) },
    organizationId: {
      $in: access.projects.map((project) => project.organizationId),
    },
  })
    .select("name")
    .lean();
  const names = new Map(users.map((user) => [String(user._id), user.name]));
  res.json({
    success: true,
    pagination: pageInfo(page, limit, total),
    data: documents.map((document) =>
      present(
        document,
        projectNames.get(String(document.projectId)),
        names.get(String(document.uploadedBy)),
        canDeleteDocument(actor, document, access.protectedInvoices),
      ),
    ),
  });
};

async function authorizedDocument(req: Parameters<RequestHandler>[0]) {
  const { id } = idParams.parse(req.params);
  const actor = actorOf(req);
  const access = await documentScope(actor);
  const document = await Document.findOne({ ...access.filter, _id: id }).select(
    "+storedName",
  );
  if (!document) throw new HttpError(404, "Document not found");
  return { actor, document, access };
}

export const getDocument: RequestHandler = async (req, res) => {
  const { actor, document, access } = await authorizedDocument(req);
  res.json({
    success: true,
    data: present(
      document,
      undefined,
      undefined,
      canDeleteDocument(actor, document, access.protectedInvoices),
    ),
  });
};

export const allowUpload: RequestHandler = (req, _res, next) => {
  if (actorOf(req).role === UserRole.SUPER_ADMIN)
    throw new HttpError(403, "Use an organization account to upload");
  next();
};

export function addDocument(env: Environment): RequestHandler {
  return async (req, res) => {
    const input = fields.parse(req.body);
    const actor = actorOf(req);
    await requireProject(actor, input.projectId);
    const file = req.file;
    const metadata = await validateFile(file);
    if (!file) throw new HttpError(400, "Select a file");
    if (
      input.category === "site_photo" &&
      !metadata.mimeType.startsWith("image/")
    )
      throw new HttpError(415, "Select an image for a site photograph");
    const storedName = await storeUpload(env, file.buffer);
    let document;
    try {
      document = await withProjectWrite(
        actor,
        input.projectId,
        async (project, session) => {
          const scope = workScope(project);
          await checkDocumentParent(actor, scope, input, session);
          const saved = await new Document({
            ...input,
            ...scope,
            ...metadata,
            uploadedBy: actor._id,
            storedName,
          }).save({ session });
          await recordActivity(actor, "document.uploaded", saved, session);
          return saved;
        },
      );
    } catch (error) {
      await removeUpload(env, storedName);
      throw error;
    }
    publishChange("document", document);
    publishChange("activity", {
      ...workIdentity(document),
      resourceType: "document",
    });
    res
      .status(201)
      .json({
        success: true,
        data: present(document, undefined, actor.name, true),
      });
  };
}

function workIdentity(document: DocumentRow) {
  return {
    projectId: document.projectId,
    organizationId: document.organizationId,
  };
}

export function downloadDocument(env: Environment): RequestHandler {
  return async (req, res, next) => {
    const { document } = await authorizedDocument(req);
    res.set({
      "Content-Type": document.mimeType,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    const path = uploadPath(env, document.storedName);
    res.download(
      basename(path),
      document.originalName,
      { root: dirname(path), cacheControl: false },
      (error) => {
        if (!error) return;
        if (res.headersSent) next(error);
        else {
          res.removeHeader("Content-Disposition");
          res.removeHeader("Content-Type");
          next(new HttpError(404, "File unavailable"));
        }
      },
    );
  };
}

export function deleteDocument(env: Environment): RequestHandler {
  return async (req, res) => {
    const { actor, document, access } = await authorizedDocument(req);
    if (!canDeleteDocument(actor, document, access.protectedInvoices))
      throw new HttpError(403, "You cannot delete this document");
    await withProjectWrite(
      actor,
      document.projectId,
      async (project, session) => {
        const scope = workScope(project);
        await checkDocumentParent(actor, scope, document, session);
        const deleted = await Document.findOneAndDelete({
          ...scope,
          _id: document._id,
        }).session(session);
        if (!deleted) throw new HttpError(404, "Document not found");
        await recordActivity(actor, "document.deleted", deleted, session);
      },
    );
    await removeUpload(env, document.storedName);
    publishChange("document", document);
    publishChange("activity", {
      ...workIdentity(document),
      resourceType: "document",
    });
    res.json({ success: true, data: null });
  };
}
