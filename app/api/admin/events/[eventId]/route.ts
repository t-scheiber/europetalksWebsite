import { db } from "@/lib/db";
import { NextRequest, NextResponse } from "next/server";
import { eventFormSchema } from "@/lib/validations/event";
import { requireAdminApi } from "@/lib/admin-auth";
import { z } from "zod";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ eventId: string }> }
) {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    const { eventId } = await context.params;

    // First delete all signups for this event
    await db.eventSignup.deleteMany({
      where: { eventId },
    });

    // Then delete the event itself
    await db.event.delete({
      where: { id: eventId },
    });

    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error("[EVENT_DELETE]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) {
  try {
    const admin = await requireAdminApi();
    if (admin instanceof NextResponse) return admin;

    const { eventId } = await context.params;

    const json = await request.json();
    const validatedData = eventFormSchema.parse(json);

    // Get the current event to check if form schema is changing
    const currentEvent = await db.event.findUnique({
      where: { id: eventId },
      select: { formSchemaId: true },
    });

    if (!currentEvent) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Signups only make sense next to the questions people answered, so the
    // form stays fixed once somebody has registered.
    if (currentEvent.formSchemaId !== validatedData.formSchemaId) {
      const signups = await db.eventSignup.count({ where: { eventId } });
      if (signups > 0) {
        return NextResponse.json(
          {
            error: `This event already has ${signups} signup${signups === 1 ? "" : "s"}, so its form can't be changed. Export and delete the signups first, or create a new event.`,
          },
          { status: 409 }
        );
      }
    }

    const result = await db.$transaction(async (tx) => {
      // Update the event
      const updatedEvent = await tx.event.update({
        where: { id: eventId },
        data: {
          title: validatedData.title,
          description: validatedData.description,
          startDate: new Date(validatedData.startDate),
          endDate: validatedData.endDate
            ? new Date(validatedData.endDate)
            : undefined,
          location: validatedData.location,
          imageUrl: validatedData.imageUrl,
          signup_period_json: validatedData.signupPeriodJson,
          formSchemaId: validatedData.formSchemaId,
        },
        include: {
          formSchema: {
            include: {
              fields: {
                orderBy: {
                  order: "asc",
                },
              },
              terms: {
                orderBy: {
                  order: "asc",
                },
              },
            },
          },
        },
      });

      return updatedEvent;
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("[EVENT_PATCH]", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ errors: error.issues }, { status: 400 });
    }
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
