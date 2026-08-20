package com.dailytracker.calendar;

import com.dailytracker.user.AuthDtos.UserSummary;
import com.dailytracker.user.User;
import jakarta.validation.constraints.NotBlank;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Request/response shapes for the calendar endpoints (never expose User entities directly). */
public final class CalendarDtos {

    private CalendarDtos() {
    }

    public record EventRequest(
            @NotBlank String title,
            String description,
            String location,
            Instant startTime,
            Instant endTime,
            boolean allDay,
            CalendarEvent.Recurrence recurrence,
            LocalDate recurrenceUntil,
            List<Long> participantIds) {
    }

    public record EventResponse(
            Long id,
            String title,
            String description,
            String location,
            Instant startTime,        // this occurrence's start
            Instant endTime,          // this occurrence's end
            boolean allDay,
            CalendarEvent.Recurrence recurrence,
            LocalDate recurrenceUntil,
            Instant seriesStartTime,  // the master's first-occurrence start (for editing the series)
            Instant seriesEndTime,
            Long organizerId,
            String organizerName,
            List<UserSummary> participants,
            boolean mine) {

        /** A single (possibly recurring) occurrence with the given display start/end. */
        public static EventResponse of(CalendarEvent e, User viewer, Instant occStart, Instant occEnd) {
            User organizer = e.getOwner();
            List<UserSummary> parts = e.getParticipants().stream()
                    .map(UserSummary::of)
                    .sorted((a, b) -> a.displayName().compareToIgnoreCase(b.displayName()))
                    .toList();
            boolean mine = viewer != null && organizer != null
                    && organizer.getId().equals(viewer.getId());
            return new EventResponse(
                    e.getId(), e.getTitle(), e.getDescription(), e.getLocation(),
                    occStart, occEnd, e.isAllDay(),
                    e.getRecurrence(), e.getRecurrenceUntil(),
                    e.getStartTime(), e.getEndTime(),
                    organizer == null ? null : organizer.getId(),
                    organizer == null ? null : organizer.getDisplayNameOrUsername(),
                    parts, mine);
        }

        public static EventResponse of(CalendarEvent e, User viewer) {
            return of(e, viewer, e.getStartTime(), e.getEndTime());
        }
    }
}
