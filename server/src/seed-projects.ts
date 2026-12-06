import mongoose, { Types } from "mongoose";
import { Milestone } from "./models/milestone.model";
import { Phase } from "./models/phase.model";
import { Project } from "./models/project.model";
import { Task, type TaskFields } from "./models/task.model";
import { TaskComment } from "./models/task-comment.model";
import { User } from "./models/user.model";
import { todayUtc } from "./utils/project-validation";

const projectNames: Record<string, string[]> = {
  northfield: [
    "Northfield Residential Complex",
    "Birch Park Townhomes",
    "Harbor View Clinic",
    "Riverside Community Hall",
  ],
  summit: [
    "Summit Commercial Plaza",
    "Maple Creek Office Annex",
    "Summit Transit Depot",
  ],
  cedarstone: [
    "Cedarstone Warehouse Development",
    "Granite Logistics Yard",
    "Eastbank Utility Building",
  ],
};

export function demoProjectRecordId(slug: string, index: number, offset = 0) {
  const group = Object.keys(projectNames).indexOf(slug) + 1;
  return new Types.ObjectId(
    "5600000000000000" +
      (group * 1000 + index * 100 + offset).toString(16).padStart(8, "0"),
  );
}

export function demoProjectIds(slug: string) {
  return (projectNames[slug] ?? []).map((_, index) =>
    demoProjectRecordId(slug, index),
  );
}

const constructionTasks = [
  [
    "Survey site boundaries",
    "Confirm the work area and mark the temporary access route.",
  ],
  [
    "Complete foundation excavation",
    "Excavate to the design depth and record formation levels.",
  ],
  [
    "Inspect reinforcement layout",
    "Check bar spacing and concrete cover against the foundation drawings.",
  ],
  [
    "Verify concrete curing",
    "Review curing logs and confirm samples are ready for testing.",
  ],
  [
    "Install electrical conduits",
    "Route conduits through marked risers and coordinate inspection access.",
  ],
  [
    "Pressure-test plumbing lines",
    "Inspect joints and record pressure readings before enclosure.",
  ],
  [
    "Complete waterproofing inspection",
    "Check membrane laps and run the specified water test.",
  ],
  [
    "Install external door frames",
    "Confirm opening dimensions and line up frames before fixing.",
  ],
  [
    "Verify emergency exit signage",
    "Check sightlines and verify sign placement along exit routes.",
  ],
  [
    "Prepare final site inspection",
    "Collect completion records and confirm access to each inspection area.",
  ],
] as const;

export async function seedProjects(
  slug: string,
  organizationId: Types.ObjectId,
) {
  const names = projectNames[slug];
  if (!names) return;
  const users = await User.find({ organizationId, isActive: true })
    .select("email")
    .lean();
  const byEmail = new Map(users.map((user) => [user.email, user._id]));
  const admin = byEmail.get(`admin.${slug}@example.com`);
  if (!admin) return;
  const team = [
    "manager",
    "manager2",
    "engineer",
    "engineer2",
    "contractor",
    "contractor2",
  ].flatMap((role) => {
    const id = byEmail.get(`${role}.${slug}@example.com`);
    return id ? [id] : [];
  });
  const seedGroup = Object.keys(projectNames).indexOf(slug);
  const today = todayUtc().getTime();
  const day = (offset: number) => new Date(today + offset * 86400000);

  for (const [index, name] of names.entries()) {
    const base = (seedGroup + 1) * 1000 + index * 100;
    const id = (offset: number) => demoProjectRecordId(slug, index, offset);
    const projectId = id(0);
    if (await Project.exists({ _id: projectId, organizationId })) continue;
    await mongoose.connection.transaction(async (session) => {
      if (
        await Project.exists({ _id: projectId, organizationId }).session(
          session,
        )
      )
        return;
      const planned = index % 3 === 2;
      await new Project({
        _id: projectId,
        organizationId,
        name,
        description: `Construction delivery and quality checks for ${name}.`,
        location: [
          `Northfield District ${index + 1}`,
          `Summit District ${index + 1}`,
          `Cedarstone District ${index + 1}`,
        ][seedGroup],
        budget: 420000000 + base * 350000,
        status: planned ? "planned" : "in_progress",
        startDate: day(planned ? 7 : -45),
        expectedCompletionDate: day(90 + index * 12),
        teamMembers: team,
        createdBy: admin,
      }).save({ session });
      const scope = { organizationId, projectId };
      const phases = [
        "Site preparation and foundation",
        "Services and envelope",
        "Finishing and handover",
      ];
      await Phase.insertMany(
        phases.map((name, phase) => ({
          ...scope,
          _id: id(1 + phase),
          name,
          description: `Coordinate ${name.toLowerCase()} activities.`,
          startDate: day((planned ? 7 : -45) + phase * 30),
          endDate: day((planned ? 7 : -45) + (phase + 1) * 30),
          order: phase + 1,
        })),
        { session },
      );
      const milestones = [
        "Foundation ready for review",
        "Services ready for testing",
        "Handover inspection scheduled",
      ];
      await Milestone.insertMany(
        milestones.map((title, phase) => {
          const submitted = !planned && phase === 0 && index % 2 === 0;
          return {
            ...scope,
            _id: id(4 + phase),
            phaseId: id(1 + phase),
            title,
            description:
              "Review the completed stage against the site checklist.",
            dueDate: day((planned ? 35 : -5) + phase * 25),
            status: submitted ? "pending_approval" : "pending",
            submittedAt: submitted ? day(-2) : null,
            submittedBy: submitted ? (team[0] ?? admin) : null,
          };
        }),
        { session },
      );
      const priorities = ["low", "medium", "high", "urgent"] as const;
      await Task.insertMany(
        constructionTasks.map(([title, description], taskIndex) => {
          const phase = taskIndex < 4 ? 0 : taskIndex < 7 ? 1 : 2;
          const status: TaskFields["status"] = planned
            ? "todo"
            : taskIndex < 3
              ? "done"
              : taskIndex === 3
                ? "in_review"
                : taskIndex === 4
                  ? "in_progress"
                  : "todo";
          const assignee = team.length
            ? team[taskIndex % team.length]
            : undefined;
          return {
            ...scope,
            _id: id(10 + taskIndex),
            title,
            description,
            phaseId: id(1 + phase),
            milestoneId: id(4 + phase),
            status,
            priority: priorities[taskIndex % priorities.length],
            createdBy: admin,
            assigneeIds: assignee ? [assignee] : [],
            dependencyIds: taskIndex === 0 ? [] : [id(9 + taskIndex)],
            dueDate: day((planned ? 20 : -20) + taskIndex * 4),
            completedAt: status === "done" ? day(-12 + taskIndex * 2) : null,
          };
        }),
        { session },
      );
      await TaskComment.insertMany(
        [
          {
            ...scope,
            _id: id(30),
            taskId: id(10),
            authorId: admin,
            content:
              "Confirm the boundary markers during the morning site walk.",
          },
          {
            ...scope,
            _id: id(31),
            taskId: id(14),
            authorId: team[0] ?? admin,
            content:
              "Coordinate the conduit route with the structural team before closing the riser.",
          },
        ],
        { session },
      );
    });
  }
}
