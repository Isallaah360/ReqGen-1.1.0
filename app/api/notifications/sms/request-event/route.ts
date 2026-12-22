import { preflight } from "@/lib/server/cors";
import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { accountProblem } from "@/lib/server/staffAuth";
import { whatsappFirst } from "@/lib/whatsapp";
import {
  normalizeEmail,
  normalizeNigerianPhone,
  sendSendchampEmail,
  sendSendchampSms,
} from "@/lib/sendchamp";

export const runtime = "nodejs";

type NotificationEvent = "submission_success" | "approval_pending";

type RequestRow = {
  id: string;
  request_no: string | null;
  title: string | null;
  current_owner: string | null;
  created_by: string | null;
  current_stage: string | null;
};

type RecipientRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
};

type LogChannel = "sms" | "email";
type LogStatus = "sent" | "failed";

function jsonError(message: string, status = 400) {
  return NextResponse.json(
    {
      ok: false,
      error: message,
    },
    { status }
  );
}

function smsEnabled() {
  return (
    String(process.env.SENDCHAMP_SMS_ENABLED || "").toLowerCase() !== "false" &&
    !!process.env.SENDCHAMP_API_KEY
  );
}

function emailEnabled() {
  return (
    String(process.env.SENDCHAMP_EMAIL_ENABLED || "").toLowerCase() !== "false" &&
    !!process.env.SENDCHAMP_API_KEY
  );
}

function appUrl() {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://ietreqgen.barderians.com.ng"
  );
}

function safeText(
  value: string | null | undefined,
  fallback = "—"
) {
  const clean = String(value || "").trim();
  return clean || fallback;
}

function safeName(value: string | null | undefined) {
  return safeText(value, "Staff");
}

function requestLink(requestId: string) {
  return `${appUrl()}/requests/${requestId}`;
}

function buildSubject(
  event: NotificationEvent,
  requestNo: string
) {
  if (event === "submission_success") {
    return `IET REQGEN | Request Submitted - ${requestNo}`;
  }

  return `IET REQGEN | Approval Required - ${requestNo}`;
}

function buildEmailText(input: {
  event: NotificationEvent;
  recipientName: string;
  requestNo: string;
  title: string;
  stage: string;
  link: string;
}) {
  if (input.event === "submission_success") {
    return `ISLAMIC EDUCATION TRUST
IET REQGEN WORKFLOW SYSTEM

Assalamu Alaikum ${input.recipientName},

Your request has been submitted successfully on IET REQGEN.

REQUEST DETAILS
Request No: ${input.requestNo}
Current Stage: ${input.stage}

The request has entered the official approval workflow. You may log in to monitor its progress.

Request Link:
${input.link}

This is an automated notification from IET REQGEN.

Thank you.

ISLAMIC EDUCATION TRUST
IET REQGEN Notification`;
  }

  return `ISLAMIC EDUCATION TRUST
IET REQGEN WORKFLOW SYSTEM

Assalamu Alaikum ${input.recipientName},

A request is awaiting your review and approval on IET REQGEN.

REQUEST DETAILS
Request No: ${input.requestNo}
Current Stage: ${input.stage}

ACTION REQUIRED
Please log in to IET REQGEN and take the required action.

Request Link:
${input.link}

This is an automated notification from IET REQGEN.

Thank you.

ISLAMIC EDUCATION TRUST
IET REQGEN Notification`;
}

function buildSmsText(input: {
  event: NotificationEvent;
  requestNo: string;
  stage: string;
  link: string;
}) {
  if (input.event === "submission_success") {
    return `IET REQGEN: Request ${input.requestNo} submitted successfully. Current Stage: ${input.stage}. Login: ${input.link}`;
  }

  return `IET REQGEN: Request ${input.requestNo} awaits your approval. Stage: ${input.stage}. Please log in: ${input.link}`;
}

async function insertLog(
  adminClient: SupabaseClient,
  input: {
    requestId: string;
    recipientUserId: string;
    phone: string | null;
    email: string | null;
    channel: LogChannel;
    message: string;
    provider: string;
    route?: string | null;
    status: LogStatus;
    error?: string | null;
    providerResponse?: unknown;
    sentBy: string;
  }
) {
  const { error } = await adminClient.from("sms_logs").insert({
    request_id: input.requestId,
    recipient_user_id: input.recipientUserId,
    phone: input.phone,
    email: input.email,
    channel: input.channel,
    message: input.message,
    provider: input.provider,
    route: input.route || null,
    status: input.status,
    error: input.error || null,
    provider_response: input.providerResponse || null,
    sent_by: input.sentBy,
  });

  if (error) {
    console.error("ReqGen notification log insert failed:", {
      channel: input.channel,
      status: input.status,
      error: error.message,
    });
  }
}

async function isRegistryOrSuperAdmin(admin: SupabaseClient, userId: string): Promise<boolean> {
  const [{ data: p }, { data: roles }] = await Promise.all([
    admin.from("profiles").select("role,system_account,is_active").eq("id", userId).maybeSingle(),
    admin.from("profile_roles").select("role_key,is_active").eq("profile_id", userId),
  ]);
  const prof = p as { role?: string | null; system_account?: string | null; is_active?: boolean | null } | null;
  if (!prof || prof.is_active === false) return false;
  if (prof.system_account === "superadmin") return true;
  const key = (r?: string | null) => String(r || "").toLowerCase().replace(/[^a-z]/g, "");
  return ["registry", "padg"].includes(key(prof.role)) || ((roles || []) as Array<{ role_key?: string | null; is_active?: boolean | null }>).some((r) => r.is_active !== false && ["registry", "padg"].includes(key(r.role_key)));
}

export async function POST(req: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return jsonError(
      "Server environment variables are incomplete.",
      500
    );
  }

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();

  if (!token) {
    return jsonError("Unauthorized.", 401);
  }

  const userClient = createClient(supabaseUrl, anonKey);
  const adminClient = createClient(supabaseUrl, serviceKey);

  const {
    data: { user },
    error: userErr,
  } = await userClient.auth.getUser(token);

  if (userErr || !user) {
    return jsonError("Invalid session.", 401);
  }
  const inactive = await accountProblem(adminClient, user.id);
  if (inactive) return jsonError(inactive, 403);

  const body = await req.json().catch(() => null);

  const requestId = String(body?.requestId || "").trim();
  const event = String(body?.event || "").trim() as NotificationEvent;

  if (!requestId) {
    return jsonError("requestId is required.");
  }

  if (!["submission_success", "approval_pending"].includes(event)) {
    return jsonError("Invalid notification event.");
  }

  const {
    data: requestRow,
    error: reqErr,
  } = await adminClient
    .from("requests")
    .select(
      "id,request_no,title,current_owner,created_by,current_stage"
    )
    .eq("id", requestId)
    .single();

  if (reqErr || !requestRow) {
    return jsonError("Request not found.", 404);
  }

  const requestData = requestRow as RequestRow;

  // Only the request's creator or its current approval officer may trigger
  // notifications for it (same rule as request-approval). Without this check,
  // any logged-in user could send SMS/email — and spend SMS credit — for any
  // request ID they could guess.
  // 6.4.3: Registry (the PA to the DG) or the Super Admin may also tell the officer now holding a
  // request (used when Registry hands the DG's requests to the Acting for the DG).
  const registryMayTell = event === "approval_pending" && requestData.created_by !== user.id && requestData.current_owner !== user.id
    ? await isRegistryOrSuperAdmin(adminClient, user.id)
    : false;
  if (
    requestData.created_by !== user.id &&
    requestData.current_owner !== user.id &&
    !registryMayTell
  ) {
    return jsonError(
      "You are not allowed to send notifications for this request.",
      403
    );
  }

  const recipientUserId =
    event === "submission_success"
      ? requestData.created_by
      : requestData.current_owner;

  if (!recipientUserId) {
    return jsonError(
      "No recipient found for this notification event."
    );
  }

  const {
    data: recipientRow,
    error: recErr,
  } = await adminClient
    .from("profiles")
    .select("id,full_name,email,phone")
    .eq("id", recipientUserId)
    .single();

  if (recErr || !recipientRow) {
    return jsonError(
      "Recipient profile not found.",
      404
    );
  }

  const recipient = recipientRow as RecipientRow;

  const recipientName = safeName(recipient.full_name);
  const recipientEmail = normalizeEmail(recipient.email);
  const phone = normalizeNigerianPhone(recipient.phone);

  const requestNo = safeText(
    requestData.request_no,
    "Request"
  );

  const title = safeText(
    requestData.title,
    "Request"
  );

  const stage = safeText(
    requestData.current_stage,
    "Pending Review"
  );

  const link = requestLink(requestData.id);

  const subject = buildSubject(
    event,
    requestNo
  );

  const emailText = buildEmailText({
    event,
    recipientName,
    requestNo,
    title,
    stage,
    link,
  });

  const smsText = buildSmsText({
    event,
    requestNo,
    stage,
    link,
  });

  let emailResult: unknown = null;
  let smsResult: unknown = null;

  let emailSent = false;
  let smsSent = false;

  let emailError: string | null = null;
  let smsError: string | null = null;

  /*
   * EMAIL NOTIFICATION
   */
  if (emailEnabled() && recipientEmail) {
    try {
      emailResult = await sendSendchampEmail({
        to: {
          email: recipientEmail,
          name: recipientName,
        },
        subject,
        text: emailText,
      });

      emailSent = true;

      await insertLog(adminClient, {
        requestId: requestData.id,
        recipientUserId: recipient.id,
        phone,
        email: recipientEmail,
        channel: "email",
        message: emailText,
        provider: "sendchamp-email",
        route: null,
        status: "sent",
        providerResponse: emailResult,
        sentBy: user.id,
      });
    } catch (emailErr: unknown) {
      emailError =
        emailErr instanceof Error
          ? emailErr.message
          : "Email notification failed.";

      await insertLog(adminClient, {
        requestId: requestData.id,
        recipientUserId: recipient.id,
        phone,
        email: recipientEmail,
        channel: "email",
        message: emailText,
        provider: "sendchamp-email",
        route: null,
        status: "failed",
        error: emailError,
        providerResponse: emailResult,
        sentBy: user.id,
      });
    }
  } else if (emailEnabled() && !recipientEmail) {
    emailError =
      "Recipient email is missing or invalid.";

    await insertLog(adminClient, {
      requestId: requestData.id,
      recipientUserId: recipient.id,
      phone,
      email: recipient.email || null,
      channel: "email",
      message: emailText,
      provider: "sendchamp-email",
      route: null,
      status: "failed",
      error: emailError,
      providerResponse: null,
      sentBy: user.id,
    });
  }

  /*
   * 6.4.0: WHATSAPP FIRST. When Meta accepts it, the SMS copy is left out; the e-mail still goes.
   */
  const wa = await whatsappFirst({
    admin: adminClient,
    intent: event === "submission_success" ? "request_submitted" : "approval_required",
    phone: recipient.phone,
    params: [recipientName, requestNo, stage],
    userId: recipient.id,
    requestId: requestData.id,
    sentBy: user.id,
  });

  /*
   * SMS NOTIFICATION
   */
  if (smsEnabled() && phone && !wa.skipSms) {
    try {
      smsResult = await sendSendchampSms({
        to: phone,
        message: smsText,
        route:
          (
            process.env.SENDCHAMP_ROUTE as
            | "dnd"
            | "non_dnd"
            | "international"
            | undefined
          ) || "dnd",
      });

      smsSent = true;

      await insertLog(adminClient, {
        requestId: requestData.id,
        recipientUserId: recipient.id,
        phone,
        email: recipientEmail,
        channel: "sms",
        message: smsText,
        provider: "sendchamp-sms",
        route:
          process.env.SENDCHAMP_ROUTE ||
          "dnd",
        status: "sent",
        providerResponse: smsResult,
        sentBy: user.id,
      });
    } catch (smsErr: unknown) {
      smsError =
        smsErr instanceof Error
          ? smsErr.message
          : "SMS notification failed.";

      await insertLog(adminClient, {
        requestId: requestData.id,
        recipientUserId: recipient.id,
        phone,
        email: recipientEmail,
        channel: "sms",
        message: smsText,
        provider: "sendchamp-sms",
        route:
          process.env.SENDCHAMP_ROUTE ||
          "dnd",
        status: "failed",
        error: smsError,
        providerResponse: smsResult,
        sentBy: user.id,
      });
    }
  } else if (smsEnabled() && !phone && !wa.sent) {
    smsError =
      "Recipient phone number is missing or invalid.";

    await insertLog(adminClient, {
      requestId: requestData.id,
      recipientUserId: recipient.id,
      phone: recipient.phone || null,
      email: recipientEmail,
      channel: "sms",
      message: smsText,
      provider: "sendchamp-sms",
      route:
        process.env.SENDCHAMP_ROUTE ||
        "dnd",
      status: "failed",
      error: smsError,
      providerResponse: null,
      sentBy: user.id,
    });
  }

  /*
   * DELIVERY RESULT
   */
  if (!emailSent && !smsSent && !wa.sent) {
    return jsonError(
      emailError ||
      smsError ||
      "Notification could not be delivered through SMS or Email.",
      500
    );
  }

  return NextResponse.json({
    ok: true,
    event,
    recipient: recipientName,
    emailSent,
    smsSent,
    whatsappSent: wa.sent,
    emailError,
    smsError,
    message: [wa.sent ? "WhatsApp" : "", emailSent ? "Email" : "", smsSent ? "SMS" : ""].filter(Boolean).join(", ") + " notification sent.",
  });
}
// v4.7.1: the app (https://localhost) uses the same notices as the website
export const OPTIONS = preflight;
