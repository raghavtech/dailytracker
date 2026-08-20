package com.dailytracker.calendar;

import com.dailytracker.calendar.CalendarDtos.EventRequest;
import com.dailytracker.calendar.CalendarDtos.EventResponse;
import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import com.dailytracker.user.UserRepository;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@RestController
@RequestMapping("/api/calendar")
public class CalendarController {

    private final CalendarEventRepository events;
    private final CalendarService calendarService;
    private final UserRepository users;

    public CalendarController(CalendarEventRepository events, CalendarService calendarService,
                              UserRepository users) {
        this.events = events;
        this.calendarService = calendarService;
        this.users = users;
    }

    /** The current user's events (organized or invited) overlapping the window. */
    @GetMapping("/events")
    public List<EventResponse> myEvents(@AuthenticationPrincipal User me,
                                        @RequestParam(required = false) String from,
                                        @RequestParam(required = false) String to) {
        Instant fromI = parse(from, Instant.now().minus(90, ChronoUnit.DAYS));
        Instant toI = parse(to, Instant.now().plus(365, ChronoUnit.DAYS));
        return calendarService.forUser(me, fromI, toI);
    }

    /**
     * The schedules of the given users in the window — used to check for conflicts
     * when planning a family event. Every family member's schedule is visible.
     */
    @GetMapping("/schedule")
    public List<EventResponse> schedule(@AuthenticationPrincipal User me,
                                        @RequestParam List<Long> userIds,
                                        @RequestParam(required = false) String from,
                                        @RequestParam(required = false) String to) {
        Instant fromI = parse(from, Instant.now().minus(1, ChronoUnit.DAYS));
        Instant toI = parse(to, Instant.now().plus(30, ChronoUnit.DAYS));
        List<User> targets = users.findAllById(userIds);
        if (targets.isEmpty()) {
            return List.of();
        }
        return calendarService.forUsers(me, targets, fromI, toI);
    }

    @PostMapping("/events")
    @ResponseStatus(HttpStatus.CREATED)
    public EventResponse create(@AuthenticationPrincipal User me, @Valid @RequestBody EventRequest req) {
        CalendarEvent event = new CalendarEvent();
        event.setOwner(me);
        apply(event, req);
        return EventResponse.of(events.save(event), me);
    }

    @PutMapping("/events/{id}")
    public EventResponse update(@AuthenticationPrincipal User me, @PathVariable Long id,
                                @Valid @RequestBody EventRequest req) {
        CalendarEvent event = Ownership.requireOwned(events.findById(id), me, "CalendarEvent", id);
        apply(event, req);
        return EventResponse.of(events.save(event), me);
    }

    @DeleteMapping("/events/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        CalendarEvent event = Ownership.requireOwned(events.findById(id), me, "CalendarEvent", id);
        events.delete(event);
        return ResponseEntity.noContent().build();
    }

    private void apply(CalendarEvent event, EventRequest req) {
        event.setTitle(req.title());
        event.setDescription(req.description());
        event.setLocation(req.location());
        event.setStartTime(req.startTime());
        event.setEndTime(req.endTime());
        event.setAllDay(req.allDay());
        event.setRecurrence(req.recurrence() == null ? CalendarEvent.Recurrence.NONE : req.recurrence());
        event.setRecurrenceUntil(req.recurrenceUntil());
        Set<User> participants = new HashSet<>();
        if (req.participantIds() != null && !req.participantIds().isEmpty()) {
            participants.addAll(users.findAllById(req.participantIds()));
        }
        event.setParticipants(participants);
    }

    private static Instant parse(String value, Instant fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        return Instant.parse(value.trim());
    }
}
