import { Types } from "mongoose";
import { Approval } from "./models/approval.model";
import { Contractor } from "./models/contractor.model";
import { ContractorAssignment } from "./models/contractor-assignment.model";
import { Material } from "./models/material.model";
import { MaterialRequest } from "./models/material-request.model";
import { Milestone } from "./models/milestone.model";
import { Project } from "./models/project.model";
import { User } from "./models/user.model";
import { demoProjectIds, demoProjectRecordId } from "./seed-projects";
import { decideApproval } from "./services/approval.service";
import { submitMilestoneForApproval } from "./services/approval-record.service";
import {
  createContractor,
  createContractorAssignment,
  submitContractorInvoice,
  submitProgress,
  updateContractorAssignment,
} from "./services/contractor.service";
import {
  changeReservation,
  createMaterial,
  submitMaterialRequest,
} from "./services/inventory.service";
import { UserRole } from "./types/auth";
import { todayUtc } from "./utils/project-validation";

const specialties = [
  ["Concrete Services", "Concrete"],
  ["Electrical Works", "Electrical"],
  ["Plumbing Contractors", "Plumbing"],
  ["Steel Fabrication", "Structural steel"],
  ["Waterproofing", "Waterproofing"],
  ["Interior Finishing", "Interior finishing"],
  ["Groundworks", "Earthworks"],
  ["Safety Systems", "Site safety"],
] as const;

const supplies = [
  ["OPC Cement", "CEMENT", "Concrete", "bag"],
  ["Washed Sand", "SAND", "Aggregates", "kg"],
  ["TMT Steel 12 mm", "STEEL", "Structural", "kg"],
  ["Concrete Blocks", "BLOCK", "Masonry", "piece"],
  ["PVC Pipes", "PVC", "Plumbing", "piece"],
  ["Electrical Cable", "CABLE", "Electrical", "meter"],
  ["Ceramic Tiles", "TILE", "Finishes", "piece"],
  ["Waterproofing Compound", "WATERPROOF", "Finishes", "kg"],
  ["Primer Paint", "PAINT", "Finishes", "liter"],
  ["Hard Hats", "HAT", "Safety", "piece"],
  ["Safety Vests", "VEST", "Safety", "piece"],
  ["Curing Sheets", "SHEET", "Concrete", "piece"],
  ["Timber Formwork", "TIMBER", "Structural", "piece"],
  ["Drainage Fittings", "DRAIN", "Plumbing", "piece"],
  ["Gravel", "GRAVEL", "Aggregates", "kg"],
  ["Fire-rated Conduit", "CONDUIT", "Electrical", "meter"],
  ["Glazing Sealant", "SEALANT", "Finishes", "tube"],
  ["Anchor Bolts", "BOLT", "Structural", "piece"],
] as const;

export async function seedOperations(
  slug: string,
  organizationId: Types.ObjectId,
  password: string,
) {
  const admin = await User.findOne({
    organizationId,
    email: `admin.${slug}@example.com`,
    isActive: true,
    role: UserRole.ORGANIZATION_ADMIN,
  });
  const engineer = await User.findOne({
    organizationId,
    email: `engineer.${slug}@example.com`,
    isActive: true,
    role: UserRole.SITE_ENGINEER,
  });
  if (!admin || !engineer) return;
  const count = slug === "northfield" ? 8 : 7;
  const prefix = slug.toUpperCase();
  const firstProject = demoProjectRecordId(slug, 0);
  const secondProject = demoProjectRecordId(slug, 1);
  if (!(await Project.exists({ _id: firstProject, organizationId }))) return;
  const today = todayUtc().getTime();
  const day = (offset: number) => new Date(today + offset * 86400000);
  const group = ["northfield", "summit", "cedarstone"].indexOf(slug) + 1;
  const stableId = (offset: number) =>
    new Types.ObjectId(
      "5700000000000000" +
        (group * 1000 + offset).toString(16).padStart(8, "0"),
    );

  for (const [index, [suffix, specialization]] of specialties
    .slice(0, count)
    .entries()) {
    const contractorEmail =
      index === 0
        ? `contractor.${slug}@example.com`
        : index === 1
          ? `contractor2.${slug}@example.com`
          : `trade${index + 1}.${slug}@example.com`;
    const owner = [
      "Robin",
      "Drew",
      "Parker",
      "Kendall",
      "Harper",
      "Lennon",
      "Reese",
      "Quinn",
    ][index];
    const companyName = `${["Oakline", "Summit", "Cedarstone"][group - 1]} ${suffix}`;
    const user =
      (await User.findOne({ organizationId, email: contractorEmail })) ??
      (await User.create({
        organizationId,
        email: contractorEmail,
        password,
        role: UserRole.CONTRACTOR,
        name: `${owner} ${["Alder", "Cove", "Stone"][group - 1]}`,
      }));
    if (user.role !== UserRole.CONTRACTOR || !user.isActive) continue;
    let profile = await Contractor.findOne({
      organizationId,
      userId: user._id,
    });
    if (!profile) {
      profile = await createContractor(admin, {
        userId: user.id,
        companyName,
        contactPerson: user.name,
        email: contractorEmail,
        phone: `+1 202-555-01${40 + group * 8 + index}`,
        address: `${12 + index} Trade Park Road`,
        specialization,
        description: `Fictional ${specialization.toLowerCase()} crew for SiteTrack demonstrations.`,
      });
      if (index === count - 1)
        await Contractor.updateOne(
          { organizationId, _id: profile._id },
          { isActive: false },
        );
    }
    if (index >= 6 || !profile.isActive) continue;
    const id = stableId(index);
    const projectId = index % 2 === 0 ? firstProject : secondProject;
    if (!(await Project.exists({ _id: projectId, organizationId }))) continue;
    if (await ContractorAssignment.exists({ _id: id, organizationId }))
      continue;
    const assignment = await createContractorAssignment(
      admin,
      {
        contractorId: profile.id,
        projectId: String(projectId),
        phaseId: null,
        title: `${specialization} work package`,
        description:
          "Complete the site scope and submit supporting progress notes.",
        agreedAmountPaise: 850000 + index * 150000,
        startDate: day(-20),
        expectedCompletionDate: day(60),
      },
      id,
    );
    await submitProgress(user, assignment.id, {
      progress: index === 0 ? 100 : 15 + index * 10,
      description:
        "Completed the latest site walk and recorded the installed quantities.",
    });
    if (index === 0)
      await updateContractorAssignment(admin, assignment.id, {
        status: "completed",
      });
    const invoice = await submitContractorInvoice(user, {
      assignmentId: assignment.id,
      invoiceNumber: `DEMO-${group}-${index + 1}`,
      description: "Interim payment application against the work package.",
      amountPaise: 125000 + index * 25000,
    });
    const approval = await Approval.findOne({
      organizationId,
      type: "contractor_invoice",
      resourceId: invoice._id,
    }).orFail();
    if (index % 3 !== 2)
      await decideApproval(
        admin,
        approval.id,
        index % 3 === 0 ? "approved" : "rejected",
        index % 3 === 0
          ? "Progress and quantities verified."
          : "Revise the billing breakdown with the measured quantities.",
      );
  }

  const materials = [];
  for (const [index, [name, code, category, unit]] of supplies.entries()) {
    const sku = `${prefix}-${code}`;
    const material =
      (await Material.findOne({ organizationId, sku })) ??
      (await createMaterial(admin, {
        sku,
        name,
        category,
        unit,
        reorderLevel: 20 + index,
        unitCostPaise: 1000 + index * 725,
        stockQuantity: index >= 12 && index <= 14 ? 12 : 180 + index * 20,
        description: `Shared stock for ${slug} project sites.`,
      }));
    materials.push(material);
  }
  if (
    slug === "northfield" &&
    !(await Material.exists({ organizationId, sku: "DEMO-CEMENT-100" }))
  ) {
    await createMaterial(admin, {
      sku: "DEMO-CEMENT-100",
      name: "Concurrency Demo Cement",
      unit: "bag",
      category: "Concrete",
      reorderLevel: 20,
      unitCostPaise: 36500,
      stockQuantity: 100,
      description:
        "Starting inventory for the concurrent reservation demonstration.",
    });
  }

  for (const [index, material] of materials.slice(0, 6).entries()) {
    const idempotencyKey = `seed-part3-${slug}-${index}`;
    const projectId = index % 2 === 0 ? firstProject : secondProject;
    if (
      !material.isActive ||
      material.stockQuantity - material.reservedQuantity < 20 ||
      (await MaterialRequest.exists({
        organizationId,
        requestedBy: engineer._id,
        idempotencyKey,
      })) ||
      !(await Project.exists({
        _id: projectId,
        organizationId,
        teamMembers: engineer._id,
      }))
    )
      continue;
    const { request } = await submitMaterialRequest(engineer, {
      projectId: String(projectId),
      materialId: material.id,
      quantity: 20,
      requiredDate: day(5 + index),
      purpose: `Reserve ${material.name.toLowerCase()} for the upcoming construction stage.`,
      idempotencyKey,
    });
    if (index === 0) continue;
    if (index === 5) {
      await changeReservation(engineer, request.id, "cancel", {
        reason: "The construction sequence has changed.",
      });
      continue;
    }
    const approval = await Approval.findOne({
      organizationId,
      type: "material_request",
      resourceId: request._id,
    }).orFail();
    await decideApproval(
      admin,
      approval.id,
      index === 2 ? "rejected" : "approved",
      index === 2
        ? "Revise the request against the updated bill of quantities."
        : "Quantity checked against the work plan.",
    );
    if (index === 3 || index === 4)
      await changeReservation(admin, request.id, "consume", {
        quantity: index === 3 ? 20 : 8,
        reason: "Issued to the work crew and consumed on site.",
      });
  }

  const mobilizationContractor = await User.findOne({
    organizationId,
    email: `contractor.${slug}@example.com`,
    role: UserRole.CONTRACTOR,
    isActive: true,
  });
  const mobilizationProfile = mobilizationContractor
    ? await Contractor.findOne({
        organizationId,
        userId: mobilizationContractor._id,
        isActive: true,
      })
    : null;
  const safetyVests = materials[10];
  let availableVests = safetyVests
    ? safetyVests.stockQuantity - safetyVests.reservedQuantity
    : 0;
  for (const [index, projectId] of demoProjectIds(slug).slice(2).entries()) {
    const project = await Project.findOne({
      _id: projectId,
      organizationId,
      status: { $in: ["planned", "in_progress"] },
    });
    if (!project) continue;

    const assignmentId = stableId(20 + index);
    if (
      mobilizationContractor &&
      mobilizationProfile &&
      project.teamMembers.some((id) => id.equals(mobilizationContractor._id)) &&
      !(await ContractorAssignment.exists({
        _id: assignmentId,
        organizationId,
      }))
    ) {
      const assignment = await createContractorAssignment(
        admin,
        {
          contractorId: mobilizationProfile.id,
          projectId: project.id,
          phaseId: null,
          title: "Site access and mobilization",
          description:
            "Set up the delivery route, temporary barriers, and muster point for the first work crew.",
          agreedAmountPaise: 480000,
          startDate: project.startDate,
          expectedCompletionDate: new Date(+project.startDate + 30 * 86400000),
        },
        assignmentId,
      );
      if (project.status === "in_progress") {
        await submitProgress(mobilizationContractor, assignment.id, {
          progress: 35,
          description:
            "Marked the delivery route and installed temporary pedestrian barriers at the gate.",
        });
        await submitContractorInvoice(mobilizationContractor, {
          assignmentId: assignment.id,
          invoiceNumber: `DEMO-${group}-MOB-${index + 1}`,
          description: "First mobilization claim for the temporary barriers.",
          amountPaise: 96000,
        });
      }
    }

    const idempotencyKey = `demo-mobilization-${slug}-${index + 1}`;
    if (
      safetyVests?.isActive &&
      availableVests >= 8 &&
      project.teamMembers.some((id) => id.equals(engineer._id)) &&
      !(await MaterialRequest.exists({
        organizationId,
        requestedBy: engineer._id,
        idempotencyKey,
      }))
    ) {
      await submitMaterialRequest(engineer, {
        projectId: project.id,
        materialId: safetyVests.id,
        quantity: 8,
        requiredDate: new Date(Math.max(+day(7), +project.startDate)),
        purpose: "Issue high-visibility vests to the first work crew.",
        idempotencyKey,
      });
      availableVests -= 8;
    }
  }

  const phaseId = demoProjectRecordId(slug, 0, 1);
  const projectAccessible = await Project.exists({
    _id: firstProject,
    organizationId,
    teamMembers: engineer._id,
  });
  if (!projectAccessible) return;
  for (const [index, title] of [
    "Foundation inspection checklist",
    "Embedded services inspection",
    "Site safety handover",
  ].entries()) {
    const id = stableId(50 + index);
    if (await Milestone.exists({ _id: id, organizationId })) continue;
    await Milestone.create({
      _id: id,
      organizationId,
      projectId: firstProject,
      phaseId,
      title,
      description: "Submit the inspection summary for a management decision.",
      dueDate: day(15 + index * 5),
    });
    await submitMilestoneForApproval(engineer, String(id));
    const approval = await Approval.findOne({
      organizationId,
      type: "milestone",
      resourceId: id,
    }).orFail();
    if (index !== 2)
      await decideApproval(
        admin,
        approval.id,
        index === 0 ? "approved" : "rejected",
        index === 0
          ? "Inspection checklist verified."
          : "Record the missing reinspection before resubmitting.",
      );
  }
}
