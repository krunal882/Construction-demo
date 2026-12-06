import { seedFinance } from "./seed-finance";
import { seedCollaboration } from "./seed-collaboration";
import { seedDocuments } from "./seed-documents";
import { Organization } from "./models/organization.model";
import { User } from "./models/user.model";
import { seedProjects } from "./seed-projects";
import { seedOperations } from "./seed-operations";
import { reconcileMilestoneApprovals } from "./services/approval-record.service";
import type { UploadStorage } from "./services/document-storage.service";
import { UserRole } from "./types/auth";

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

export async function seedDemoData(
  seedPassword: string,
  storage: UploadStorage,
) {
  const globalEmail = "superadmin@example.com";
  if (!(await User.exists({ email: globalEmail }))) {
    await User.create({
      name: "Taylor Finch",
      email: globalEmail,
      password: seedPassword,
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
          password: seedPassword,
          role: account.role,
          organizationId: organization._id,
          phone: `+1 202-555-01${20 + index * accounts.length + accountIndex}`,
        });
      }
    }
    await seedProjects(fields.slug, organization._id);
    await seedOperations(fields.slug, organization._id, seedPassword);
    await seedDocuments(fields.slug, organization._id, storage);
    await seedCollaboration(fields.slug, organization._id);
    await seedFinance(fields.slug, organization._id);
  }
  await reconcileMilestoneApprovals();
}
