import { seedFinance } from "./seed-finance";
import { seedCollaboration } from "./seed-collaboration";
import mongoose from "mongoose";
import { connectDatabase } from "./config/database";
import { readEnvironment } from "./config/env";
import { Organization } from "./models/organization.model";
import { User } from "./models/user.model";
import { seedProjects } from "./seed-projects";
import { seedOperations } from "./seed-operations";
import { reconcileMilestoneApprovals } from "./services/approval-record.service";
import { UserRole } from "./types/auth";
import { password } from "./utils/validation";

const organizations = [
  {
    name: "Northfield Construction",
    slug: "northfield",
    phone: "+1 202-555-0101",
    address: "14 Beacon Lane, Northfield",
  },
  {
    name: "Summit Buildworks",
    slug: "summit",
    phone: "+1 202-555-0102",
    address: "27 Ridgeline Drive, Summit",
  },
  {
    name: "Cedarstone Infrastructure",
    slug: "cedarstone",
    phone: "+1 202-555-0103",
    address: "63 Willow Way, Cedarstone",
  },
];

const accounts = [
  { handle: "admin", role: UserRole.ORGANIZATION_ADMIN, firstName: "Avery" },
  { handle: "manager", role: UserRole.PROJECT_MANAGER, firstName: "Jordan" },
  { handle: "manager2", role: UserRole.PROJECT_MANAGER, firstName: "Rowan" },
  { handle: "engineer", role: UserRole.SITE_ENGINEER, firstName: "Casey" },
  { handle: "engineer2", role: UserRole.SITE_ENGINEER, firstName: "Morgan" },
  { handle: "contractor", role: UserRole.CONTRACTOR, firstName: "Cameron" },
  { handle: "contractor2", role: UserRole.CONTRACTOR, firstName: "Riley" },
];
const surnames = ["Mercer", "Vale", "Ellery"];

async function seed() {
  if (process.env.NODE_ENV === "production")
    throw new Error("Development seeding is disabled in production.");
  const env = readEnvironment();
  if (env.NODE_ENV !== "development")
    throw new Error("Set NODE_ENV to development to seed demo accounts.");
  const parsed = password.safeParse(env.SEED_PASSWORD);
  if (!parsed.success)
    throw new Error("Set SEED_PASSWORD to a valid development password.");

  await connectDatabase(env.MONGODB_URI);
  const globalEmail = "superadmin@example.com";
  if (!(await User.exists({ email: globalEmail }))) {
    await User.create({
      name: "Taylor Finch",
      email: globalEmail,
      password: parsed.data,
      role: UserRole.SUPER_ADMIN,
    });
  }

  for (const [index, fields] of organizations.entries()) {
    const now = new Date();
    const organization = await Organization.findOneAndUpdate(
      { slug: fields.slug },
      {
        $setOnInsert: {
          ...fields,
          email: `office.${fields.slug}@example.com`,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: "after", timestamps: false },
    );

    for (const [accountIndex, account] of accounts.entries()) {
      const email = `${account.handle}.${fields.slug}@example.com`;
      if (!(await User.exists({ email }))) {
        await User.create({
          name: `${account.firstName} ${surnames[index]}`,
          email,
          password: parsed.data,
          role: account.role,
          organizationId: organization._id,
          phone: `+1 202-555-01${20 + index * accounts.length + accountIndex}`,
        });
      }
    }
    await seedProjects(fields.slug, organization._id);
    await seedOperations(fields.slug, organization._id, parsed.data);
    await seedCollaboration(fields.slug, organization._id);
    await seedFinance(fields.slug, organization._id);
  }
  await reconcileMilestoneApprovals();
  console.log("SiteTrack demo records are available.");
}

seed()
  .catch((error: unknown) => {
    if (
      error instanceof Error &&
      [
        "Invalid environment",
        "Development seeding",
        "Set NODE_ENV",
        "Set SEED_PASSWORD",
      ].some((prefix) => error.message.startsWith(prefix))
    ) {
      console.error(error.message);
    } else {
      console.error(
        "Seeding failed. Check the database connection and existing demo records.",
      );
    }
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
