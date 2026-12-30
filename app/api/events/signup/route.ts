import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import { format } from "date-fns";
import { escapeHtml } from "@/lib/escape-html";
import { allowSubmission } from "@/lib/form-limit";
import { z } from "zod";

const signupSchema = z.looseObject({
  eventId: z.string().min(1).max(100),
  fullName: z.string().trim().min(1).max(200),
  email: z.string().email().max(254),
});

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_SERVER_HOST,
  port: Number(process.env.EMAIL_SERVER_PORT),
  auth: {
    user: process.env.EVENT_SIGNUP_EMAIL_SERVER_USER,
    pass: process.env.EVENT_SIGNUP_EMAIL_SERVER_PASSWORD,
  },
  secure: false,
  requireTLS: true,
  tls: {
    minVersion: "TLSv1.2",
    rejectUnauthorized: false,
  },
});

// Add verification
transporter.verify(function (error, success) {
  if (error) {
    console.error("Event signup server connection failed:", error);
  } else {
    console.warn("Event signup server is ready to take messages", success);
  }
});

export async function POST(request: Request) {
  try {
    const parsed = signupSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid signup" }, { status: 400 });
    }
    const { eventId, fullName, email, ...formData } = parsed.data;

    const event = await db.event.findUnique({
      where: { id: eventId },
      select: {
        title: true,
        formSchema: {
          include: {
            fields: true,
            terms: true
          }
        }
      },
    });
    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    if (!allowSubmission(request.headers, email)) {
      return NextResponse.json({ error: "Too many signups. Please try again later." }, { status: 429 });
    }

    // Keep only answers to questions on this event's form
    const known = new Set(["termsAgreement", ...(event.formSchema?.fields.map((field) => field.name) ?? [])]);
    const formattedFormData = Object.entries(formData).reduce(
      (acc, [key, value]) => {
        if (!known.has(key)) return acc;
        // If the value is a valid ISO date string, format it for display
        const date = new Date(String(value));
        if (
          !isNaN(date.getTime()) &&
          typeof value === "string" &&
          value.match(/^\d{4}-\d{2}-\d{2}/)
        ) {
          acc[key] = format(date, "PPP");
        } else {
          acc[key] = String(value).slice(0, 5000);
        }
        return acc;
      },
      {} as Record<string, string>
    );

    // Save to database using the existing db connection
    await db.eventSignup.create({
      data: {
        eventId,
        fullName,
        email,
        formData: formattedFormData,
      },
    });

    // The signup is saved. A mail problem must not report a failure, or people
    // register twice.
    const mails = await Promise.allSettled([
      // Confirmation to the visitor
      transporter.sendMail({
      from: `"EuropeTalks" <${process.env.EVENT_SIGNUP_EMAIL_FROM}>`,
      to: email,
      subject: "Event Registration Confirmation",
      html: `
        <h1>Thank you for registering!</h1>
        <p>Dear ${escapeHtml(fullName)},</p>
        <p>Your registration for our EuropeTalks event "${escapeHtml(
          event.title
        )}" has been received. We'll send you more details soon.</p>
        <h2>Your Registration Details:</h2>
        ${Object.entries(formattedFormData)
          .map(([key, value]) => {
            const field = event.formSchema?.fields.find(f => f.name === key);
            return `<p><strong>${escapeHtml(field?.label || key)}:</strong> ${escapeHtml(value)}</p>`;
          })
          .join("\n")}
      `,
      }),
      // Notification to the admin
      transporter.sendMail({
      from: `"EuropeTalks" <${process.env.EVENT_SIGNUP_EMAIL_FROM}>`,
      to: process.env.SEND_TO_EMAIL,
      subject: "New Event Registration",
      html: `
        <h1>New Registration</h1>
        <p>Event: ${escapeHtml(event.title)} (ID: ${escapeHtml(eventId)})</p>
        <p>Name: ${escapeHtml(fullName)}</p>
        <p>Email: ${escapeHtml(email)}</p>
        <h2>Form Data:</h2>
        ${Object.entries(formattedFormData)
          .map(([key, value]) => {
            const field = event.formSchema?.fields.find(f => f.name === key);
            return `<p><strong>${escapeHtml(field?.label || key)}:</strong> ${escapeHtml(value)}</p>`;
          })
          .join("\n")}
      `,
      }),
    ]);
    for (const mail of mails) {
      if (mail.status === "rejected") console.error("Signup email failed:", mail.reason);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error processing signup:", error);
    return NextResponse.json(
      { error: "Failed to process signup" },
      { status: 500 }
    );
  }
}
