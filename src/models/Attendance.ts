import mongoose, { Schema, Document, Model } from "mongoose";

export interface IAttendance extends Document {
  employeeId: string;
  employeeName: string;
  department: string;
  date: string; // YYYY-MM-DD
  checkIn?: string; // HH:MM
  checkOut?: string; // HH:MM
  totalHours?: number;
  status: "Present" | "Late" | "Half-day" | "Absent" | "On Leave" | "Week Off";
  confirmation:
    | "Awaiting Employee"
    | "Awaiting Manager"
    | "Awaiting HR"
    | "Confirmed"
    | "Disputed"
    | "Locked";
  correction?: {
    status: "Pending" | "Approved" | "Rejected";
    requestedCheckIn?: string;
    requestedCheckOut?: string;
    reason: string;
    submittedAt: Date;
    reviewedBy?: string;
    reviewNote?: string;
    reviewedAt?: Date;
  };
  deviceUsed?: string;
  source?: "Biometric" | "Manual" | "CSV Import";
  exception?: string;
  branch: string;
  createdAt: Date;
  updatedAt: Date;
}

const AttendanceSchema = new Schema<IAttendance>(
  {
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    department: { type: String, required: true },
    date: { type: String, required: true, index: true },
    checkIn: { type: String },
    checkOut: { type: String },
    totalHours: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["Present", "Late", "Half-day", "Absent", "On Leave", "Week Off"],
      default: "Present",
    },
    confirmation: {
      type: String,
      enum: [
        "Awaiting Employee",
        "Awaiting Manager",
        "Awaiting HR",
        "Confirmed",
        "Disputed",
        "Locked",
      ],
      default: "Awaiting Employee",
    },
    correction: {
      status: { type: String, enum: ["Pending", "Approved", "Rejected"] },
      requestedCheckIn: { type: String },
      requestedCheckOut: { type: String },
      reason: { type: String },
      submittedAt: { type: Date },
      reviewedBy: { type: String },
      reviewNote: { type: String },
      reviewedAt: { type: Date },
    },
    deviceUsed: { type: String },
    source: {
      type: String,
      enum: ["Biometric", "Manual", "CSV Import"],
      default: "Biometric",
    },
    exception: { type: String },
    branch: { type: String, default: "Headquarters" },
  },
  { timestamps: true }
);

AttendanceSchema.index({ employeeId: 1, date: 1 }, { unique: true });

export const Attendance: Model<IAttendance> =
  mongoose.models.Attendance ||
  mongoose.model<IAttendance>("Attendance", AttendanceSchema);

export interface IMonthlyAttendanceConfirmation extends Document {
  employeeId: string;
  employeeName: string;
  department?: string;
  branch?: string;
  period: string; // YYYY-MM
  status: "Pending" | "Confirmed";
  confirmedBy: string;
  confirmedById: string;
  confirmedByRole: "employee" | "manager" | "hr_admin" | "super_admin";
  confirmedAt: Date;
  remarks?: string;
  snapshot?: {
    presentDays: number;
    lateDays: number;
    halfDays: number;
    leaveDays: number;
    absentDays: number;
    weekOffDays: number;
    holidayDays: number;
    lopDays: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const MonthlyAttendanceConfirmationSchema = new Schema<IMonthlyAttendanceConfirmation>(
  {
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String, required: true },
    department: { type: String },
    branch: { type: String },
    period: { type: String, required: true, index: true },
    status: { type: String, enum: ["Pending", "Confirmed"], default: "Confirmed" },
    confirmedBy: { type: String, required: true },
    confirmedById: { type: String, required: true },
    confirmedByRole: {
      type: String,
      enum: ["employee", "manager", "hr_admin", "super_admin"],
      required: true,
    },
    confirmedAt: { type: Date, default: Date.now },
    remarks: { type: String },
    snapshot: {
      presentDays: { type: Number, default: 0 },
      lateDays: { type: Number, default: 0 },
      halfDays: { type: Number, default: 0 },
      leaveDays: { type: Number, default: 0 },
      absentDays: { type: Number, default: 0 },
      weekOffDays: { type: Number, default: 0 },
      holidayDays: { type: Number, default: 0 },
      lopDays: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

MonthlyAttendanceConfirmationSchema.index({ employeeId: 1, period: 1 }, { unique: true });

export const MonthlyAttendanceConfirmation: Model<IMonthlyAttendanceConfirmation> =
  mongoose.models.MonthlyAttendanceConfirmation ||
  mongoose.model<IMonthlyAttendanceConfirmation>(
    "MonthlyAttendanceConfirmation",
    MonthlyAttendanceConfirmationSchema
  );

export interface IAttendanceCorrectionDoc extends Document {
  employeeId: string;
  employeeName?: string;
  date: string;
  correctionTarget: "checkIn" | "checkOut" | "both";
  originalIn?: string;
  originalOut?: string;
  requestedIn?: string;
  requestedOut?: string;
  diffSummary?: string;
  reason: string;
  correctionType?: string;
  workMode?: "Office" | "WFH" | "Client Site" | "Tour";
  ticketRef?: string;
  submittedBy: string;
  submittedAt: string;
  status: "Awaiting Manager" | "Awaiting HR" | "Approved" | "Rejected" | "Clarification";
  decisionNote?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AttendanceCorrectionDocSchema = new Schema<IAttendanceCorrectionDoc>(
  {
    employeeId: { type: String, required: true, index: true },
    employeeName: { type: String },
    date: { type: String, required: true, index: true },
    correctionTarget: {
      type: String,
      enum: ["checkIn", "checkOut", "both"],
      default: "checkIn",
    },
    originalIn: { type: String },
    originalOut: { type: String },
    requestedIn: { type: String },
    requestedOut: { type: String },
    diffSummary: { type: String },
    reason: { type: String, required: true },
    correctionType: { type: String },
    workMode: { type: String, enum: ["Office", "WFH", "Client Site", "Tour"], default: "Office" },
    ticketRef: { type: String },
    submittedBy: { type: String, required: true },
    submittedAt: { type: String, required: true },
    status: {
      type: String,
      enum: ["Awaiting Manager", "Awaiting HR", "Approved", "Rejected", "Clarification"],
      default: "Awaiting Manager",
      index: true,
    },
    decisionNote: { type: String },
    reviewedBy: { type: String },
    reviewedAt: { type: Date },
  },
  { timestamps: true }
);

export const AttendanceCorrectionModel: Model<IAttendanceCorrectionDoc> =
  mongoose.models.AttendanceCorrectionModel ||
  mongoose.model<IAttendanceCorrectionDoc>(
    "AttendanceCorrectionModel",
    AttendanceCorrectionDocSchema
  );
