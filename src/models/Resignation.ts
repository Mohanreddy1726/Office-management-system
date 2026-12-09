import mongoose, { Schema, Document as MongooseDoc, Model } from "mongoose";

export interface IResignation extends MongooseDoc {
  resignationId: string;
  employeeId: string;
  employeeName?: string;
  designation?: string;
  department?: string;
  branch?: string;
  resignationDate: string; // YYYY-MM-DD
  lastWorkingDay: string; // YYYY-MM-DD
  noticeDays: number;
  reason: string;
  reasonCategory?: string;
  handoverColleagueId?: string;
  personalPhone?: string;
  personalEmail?: string;
  comments?: string;
  managerApproval: "Pending" | "Approved" | "Rejected";
  hrApproval: "Pending" | "Approved" | "Rejected";
  approvedBy?: string;
  approvedAt?: Date;
  rejectionReason?: string;
  experienceLetterDocId?: string;
  handoverDone: boolean;
  assetReturnDone: boolean;
  documentClearance: boolean;
  financeClearance: boolean;
  settlementDone: boolean;
  accountDeactivated: boolean;
  status: "In Notice" | "Cleared" | "Settled" | "Rejected" | "Withdrawn";
  submittedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ResignationSchema = new Schema<IResignation>(
  {
    resignationId: { type: String, required: true, unique: true, index: true },
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String },
    designation: { type: String },
    department: { type: String },
    branch: { type: String },
    resignationDate: { type: String, required: true },
    lastWorkingDay: { type: String, required: true },
    noticeDays: { type: Number, default: 30 },
    reason: { type: String, required: true },
    reasonCategory: { type: String },
    handoverColleagueId: { type: String },
    personalPhone: { type: String },
    personalEmail: { type: String },
    comments: { type: String },
    managerApproval: {
      type: String,
      enum: ["Pending", "Approved", "Rejected"],
      default: "Pending",
    },
    hrApproval: {
      type: String,
      enum: ["Pending", "Approved", "Rejected"],
      default: "Pending",
      index: true,
    },
    approvedBy: { type: String },
    approvedAt: { type: Date },
    rejectionReason: { type: String },
    experienceLetterDocId: { type: String },
    handoverDone: { type: Boolean, default: false },
    assetReturnDone: { type: Boolean, default: false },
    documentClearance: { type: Boolean, default: false },
    financeClearance: { type: Boolean, default: false },
    settlementDone: { type: Boolean, default: false },
    accountDeactivated: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["In Notice", "Cleared", "Settled", "Rejected", "Withdrawn"],
      default: "In Notice",
    },
    submittedBy: { type: String },
  },
  { timestamps: true, strict: false }
);

export const ResignationModel: Model<IResignation> =
  mongoose.models.ResignationModel ||
  mongoose.model<IResignation>("ResignationModel", ResignationSchema, "resignations");
