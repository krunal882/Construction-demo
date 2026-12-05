import { Schema, model } from "mongoose";

const progressSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    contractorId: {
      type: Schema.Types.ObjectId,
      ref: "Contractor",
      required: true,
    },
    assignmentId: {
      type: Schema.Types.ObjectId,
      ref: "ContractorAssignment",
      required: true,
    },
    progress: { type: Number, required: true, min: 0, max: 100 },
    description: { type: String, required: true, maxlength: 2000 },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    submittedAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);

progressSchema.index({
  organizationId: 1,
  assignmentId: 1,
  submittedAt: -1,
  _id: -1,
});
export const ContractorProgress = model("ContractorProgress", progressSchema);
