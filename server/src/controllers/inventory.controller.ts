import { publishChange } from "../services/realtime.service";
import type { RequestHandler } from "express";
import { HttpError } from "../middleware/error.middleware";
import { InventoryMovement } from "../models/inventory-movement.model";
import { Material } from "../models/material.model";
import { MaterialRequest } from "../models/material-request.model";
import { Project } from "../models/project.model";
import { User } from "../models/user.model";
import { UserRole } from "../types/auth";
import {
  activeUpdate,
  materialCreate,
  materialList,
  materialUpdate,
  movementList,
  requestCancel,
  requestConsume,
  requestCreate,
  requestList,
  requestRelease,
  stockAdjustment,
  timeRange,
} from "../utils/operations-validation";
import { idParams, noQuery } from "../utils/project-validation";
import { pageInfo, searchPattern } from "../utils/validation";
import {
  adjustStock,
  changeMaterialStatus,
  changeReservation,
  createMaterial,
  remainingReservation,
  submitMaterialRequest,
  updateMaterial,
} from "../services/inventory.service";
import {
  operationProjectScope,
  organizationScope,
} from "../services/operations-access.service";
import {
  actorOf,
  projectManagers,
  type ProjectActor,
} from "../services/project-access.service";

type MaterialDoc = InstanceType<typeof Material>;
type RequestDoc = InstanceType<typeof MaterialRequest>;
type MovementDoc = InstanceType<typeof InventoryMovement>;

function publicMaterial(actor: ProjectActor, material: MaterialDoc) {
  const availableQuantity = material.stockQuantity - material.reservedQuantity;
  return {
    id: material.id as string,
    organizationId: material.organizationId,
    sku: material.sku,
    name: material.name,
    category: material.category,
    unit: material.unit,
    stockQuantity: material.stockQuantity,
    reservedQuantity: material.reservedQuantity,
    availableQuantity,
    reorderLevel: material.reorderLevel,
    lowStock: availableQuantity <= material.reorderLevel,
    isActive: material.isActive,
    description: material.description,
    createdAt: material.createdAt,
    updatedAt: material.updatedAt,
    ...(actor.role !== UserRole.SITE_ENGINEER && {
      unitCostPaise: material.unitCostPaise,
    }),
  };
}

async function workLabels(rows: readonly (RequestDoc | MovementDoc)[]) {
  const organizationId = { $in: rows.map((row) => row.organizationId) };
  const [projects, materials, people] = await Promise.all([
    Project.find({
      organizationId,
      _id: {
        $in: rows.flatMap((row) => (row.projectId ? [row.projectId] : [])),
      },
    })
      .select("name")
      .lean(),
    Material.find({
      organizationId,
      _id: { $in: rows.map((row) => row.materialId) },
    })
      .select("name sku unit")
      .lean(),
    User.find({
      organizationId,
      _id: {
        $in: rows.map((row) =>
          "performedBy" in row ? row.performedBy : row.requestedBy,
        ),
      },
    })
      .select("name")
      .lean(),
  ]);
  return {
    projects: new Map(projects.map((item) => [String(item._id), item.name])),
    materials: new Map(materials.map((item) => [String(item._id), item])),
    people: new Map(people.map((item) => [String(item._id), item.name])),
  };
}

async function presentRequests(actor: ProjectActor, requests: RequestDoc[]) {
  if (!requests.length) return [];
  const labels = await workLabels(requests);
  return requests.map((request) => {
    const material = labels.materials.get(String(request.materialId));
    const manage = projectManagers.includes(actor.role);
    return {
      id: request.id as string,
      organizationId: request.organizationId,
      materialId: request.materialId,
      materialName: material?.name,
      sku: material?.sku,
      unit: material?.unit,
      projectId: request.projectId,
      projectName: labels.projects.get(String(request.projectId)),
      requestedBy: request.requestedBy,
      requesterName: labels.people.get(String(request.requestedBy)),
      quantity: request.quantity,
      consumedQuantity: request.consumedQuantity,
      releasedQuantity: request.releasedQuantity,
      remainingQuantity: remainingReservation(request),
      purpose: request.purpose,
      requiredDate: request.requiredDate,
      status: request.status,
      createdAt: request.createdAt,
      canCancel:
        request.status === "pending_approval" &&
        (manage || request.requestedBy.equals(actor._id)),
      canConsume:
        manage && ["approved", "partially_consumed"].includes(request.status),
    };
  });
}

export const listMaterials: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const input = materialList.parse(req.query);
  const pattern = searchPattern(input.search);
  const filter = {
    ...organizationScope(actor, input.organizationId),
    ...(input.search && { $or: [{ name: pattern }, { sku: pattern }] }),
    ...(input.category && { category: searchPattern(input.category) }),
    ...(input.status && { isActive: input.status === "active" }),
    ...(input.lowStock && {
      $expr:
        input.lowStock === "true"
          ? {
              $lte: [
                { $subtract: ["$stockQuantity", "$reservedQuantity"] },
                "$reorderLevel",
              ],
            }
          : {
              $gt: [
                { $subtract: ["$stockQuantity", "$reservedQuantity"] },
                "$reorderLevel",
              ],
            },
    }),
  };
  const [records, total] = await Promise.all([
    Material.find(filter)
      .sort({ [input.sort]: input.order, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    Material.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: records.map((item) => publicMaterial(actor, item)),
    pagination: pageInfo(input.page, input.limit, total),
  });
};

export const getMaterial: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const material = await Material.findOne({
    _id: id,
    ...organizationScope(actor),
  });
  if (!material) throw new HttpError(404, "Material not found");
  res.json({ success: true, data: publicMaterial(actor, material) });
};

export const addMaterial: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const material = await createMaterial(actor, materialCreate.parse(req.body));
  publishChange("inventory", material);
  publishChange("activity", {
    organizationId: material.organizationId,
    resourceType: "material",
  });
  res
    .status(201)
    .json({ success: true, data: publicMaterial(actor, material) });
};

export const editMaterial: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const material = await updateMaterial(
    actor,
    id,
    materialUpdate.parse(req.body),
  );
  publishChange("inventory", material);
  res.json({ success: true, data: publicMaterial(actor, material) });
};

export const setMaterialStatus: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const { isActive } = activeUpdate.parse(req.body);
  const material = await changeMaterialStatus(actor, id, isActive);
  publishChange("inventory", material);
  res.json({ success: true, data: publicMaterial(actor, material) });
};

export const adjustMaterial: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const material = await adjustStock(
    actor,
    id,
    stockAdjustment.parse(req.body),
  );
  res.json({ success: true, data: publicMaterial(actor, material) });
};

export const listMovements: RequestHandler = async (req, res) => {
  const input = movementList.parse(req.query);
  const parentId =
    req.params.id === undefined ? undefined : idParams.parse(req.params).id;
  const actor = actorOf(req);
  const scope = await operationProjectScope(
    actor,
    input.projectId,
    input.organizationId,
  );
  const materialId = parentId ?? input.materialId;
  if (parentId && input.materialId && parentId !== input.materialId)
    throw new HttpError(400, "Material filters do not match");
  if (
    materialId &&
    !(await Material.exists({
      _id: materialId,
      ...organizationScope(actor, input.organizationId),
    }))
  ) {
    throw new HttpError(404, "Material not found");
  }
  const createdAt = timeRange(input.from, input.to);
  const filter = {
    ...scope,
    ...(materialId && { materialId }),
    ...(input.type && { type: input.type }),
    ...(input.search && { reason: searchPattern(input.search) }),
    ...(createdAt && { createdAt }),
  };
  const [items, total] = await Promise.all([
    InventoryMovement.find(filter)
      .sort({ [input.sort]: input.order, _id: -1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    InventoryMovement.countDocuments(filter),
  ]);
  const labels = await workLabels(items);
  const data = items.map((item) => ({
    id: item.id,
    materialId: item.materialId,
    materialName: labels.materials.get(String(item.materialId))?.name,
    projectId: item.projectId,
    projectName: labels.projects.get(String(item.projectId)),
    materialRequestId: item.materialRequestId,
    actorName: labels.people.get(String(item.performedBy)),
    performedBy: item.performedBy,
    type: item.type,
    quantity: item.quantity,
    stockDelta: item.stockDelta,
    reservedDelta: item.reservedDelta,
    stockAfter: item.stockAfter,
    reservedAfter: item.reservedAfter,
    unitCostPaise: item.unitCostPaise,
    reason: item.reason,
    createdAt: item.createdAt,
  }));
  res.json({
    success: true,
    data,
    pagination: pageInfo(input.page, input.limit, total),
  });
};

export const listRequests: RequestHandler = async (req, res) => {
  const actor = actorOf(req);
  const input = requestList.parse(req.query);
  const scope = await operationProjectScope(
    actor,
    input.projectId,
    input.organizationId,
  );
  const createdAt = timeRange(input.from, input.to);
  const filter = {
    ...scope,
    ...(input.materialId && { materialId: input.materialId }),
    ...(input.requestedBy && { requestedBy: input.requestedBy }),
    ...(input.status && { status: input.status }),
    ...(input.search && { purpose: searchPattern(input.search) }),
    ...(createdAt && { createdAt }),
  };
  const [requests, total] = await Promise.all([
    MaterialRequest.find(filter)
      .sort({ [input.sort]: input.order, _id: 1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    MaterialRequest.countDocuments(filter),
  ]);
  res.json({
    success: true,
    data: await presentRequests(actor, requests),
    pagination: pageInfo(input.page, input.limit, total),
  });
};

export const getRequest: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const request = await MaterialRequest.findOne({
    _id: id,
    ...(await operationProjectScope(actor)),
  });
  if (!request) throw new HttpError(404, "Material request not found");
  const [data] = await presentRequests(actor, [request]);
  res.json({ success: true, data });
};

export const addRequest: RequestHandler = async (req, res) => {
  noQuery.parse(req.query);
  const actor = actorOf(req);
  const result = await submitMaterialRequest(
    actor,
    requestCreate.parse(req.body),
  );
  const [data] = await presentRequests(actor, [result.request]);
  res.status(result.created ? 201 : 200).json({ success: true, data });
};

export function reservationAction(
  action: "cancel" | "consume" | "release",
): RequestHandler {
  return async (req, res) => {
    const { id } = idParams.parse(req.params);
    noQuery.parse(req.query);
    const actor = actorOf(req);
    const schema =
      action === "cancel"
        ? requestCancel
        : action === "release"
          ? requestRelease
          : requestConsume;
    const request = await changeReservation(
      actor,
      id,
      action,
      schema.parse(req.body ?? {}),
    );
    const [data] = await presentRequests(actor, [request]);
    res.json({ success: true, data });
  };
}
