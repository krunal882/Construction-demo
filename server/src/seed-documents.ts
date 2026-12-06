import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Types } from "mongoose";
import { ContractorInvoice } from "./models/contractor-invoice.model";
import { Document } from "./models/document.model";
import { Project } from "./models/project.model";
import { Task } from "./models/task.model";
import { User } from "./models/user.model";
import { demoProjectIds, demoProjectRecordId } from "./seed-projects";
import {
  removeUpload,
  storeUpload,
  type UploadStorage,
} from "./services/document-storage.service";
import { isDuplicateKey } from "./services/operations-access.service";
import {
  withProjectWrite,
  type ProjectActor,
} from "./services/project-access.service";
import { UserRole } from "./types/auth";

type DemoDocument = {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  uploadedBy: Types.ObjectId;
  title: string;
  originalName: string;
} & (
  | { category: "project_document" }
  | {
      category: "task_attachment";
      resourceType: "task";
      resourceId: Types.ObjectId;
    }
  | { category: "invoice"; resourceType: "invoice"; resourceId: Types.ObjectId }
);

async function seedDocument(
  storage: UploadStorage,
  actor: ProjectActor,
  document: DemoDocument,
) {
  const { _id, organizationId, projectId, originalName } = document;
  const key = { _id, organizationId, projectId };
  if (await Document.exists(key)) return;

  const file = await readFile(join(__dirname, "demo-files", originalName));
  const storedName = await storeUpload(storage, file);
  let inserted = false;
  try {
    inserted = await withProjectWrite(
      actor,
      projectId,
      async (_project, session) => {
        const scope = { organizationId, projectId };
        if (
          document.category === "invoice" &&
          !(await ContractorInvoice.exists({
            ...scope,
            _id: document.resourceId,
            status: "pending_approval",
          }).session(session))
        )
          return false;
        if (
          document.category === "task_attachment" &&
          !(await Task.exists({ ...scope, _id: document.resourceId }).session(
            session,
          ))
        )
          return false;

        const now = new Date();
        const result = await Document.updateOne(
          key,
          {
            $setOnInsert: {
              ...document,
              storedName,
              mimeType: "application/pdf",
              size: file.length,
              createdAt: now,
              updatedAt: now,
            },
          },
          { session, upsert: true, timestamps: false, runValidators: true },
        );
        return result.upsertedCount === 1;
      },
    );
  } catch (error) {
    if (!isDuplicateKey(error) || !(await Document.exists(key))) throw error;
  } finally {
    if (!inserted) await removeUpload(storage, storedName);
  }
}

export async function seedDocuments(
  slug: string,
  organizationId: Types.ObjectId,
  storage: UploadStorage,
) {
  const admin = await User.findOne({
    organizationId,
    email: `admin.${slug}@example.com`,
    role: UserRole.ORGANIZATION_ADMIN,
    isActive: true,
  });
  if (!admin) return;

  for (const [index, projectId] of demoProjectIds(slug).entries()) {
    if (!(await Project.exists({ _id: projectId, organizationId }))) continue;
    const scope = { organizationId, projectId };
    const id = (offset: number) => demoProjectRecordId(slug, index, offset);
    await seedDocument(storage, admin, {
      ...scope,
      _id: id(40),
      uploadedBy: admin._id,
      title: "Site logistics brief",
      category: "project_document",
      originalName: "site-logistics-brief.pdf",
    });

    if (index === 0) {
      for (const [offset, taskOffset] of [14, 15].entries()) {
        const taskId = id(taskOffset);
        if (!(await Task.exists({ ...scope, _id: taskId }))) continue;
        await seedDocument(storage, admin, {
          ...scope,
          _id: id(41 + offset),
          uploadedBy: admin._id,
          title: "Field inspection checklist",
          category: "task_attachment",
          resourceType: "task",
          resourceId: taskId,
          originalName: "field-inspection-checklist.pdf",
        });
      }
    }

    const invoice = await ContractorInvoice.findOne({
      ...scope,
      status: "pending_approval",
      invoiceNumber: /^DEMO-\d+-(?:3|6|MOB-[12])$/,
    }).select("_id submittedBy");
    if (invoice)
      await seedDocument(storage, admin, {
        ...scope,
        _id: id(43),
        uploadedBy: invoice.submittedBy,
        title: "Interim measurement notes",
        category: "invoice",
        resourceType: "invoice",
        resourceId: invoice._id,
        originalName: "interim-measurement-notes.pdf",
      });
  }
}
