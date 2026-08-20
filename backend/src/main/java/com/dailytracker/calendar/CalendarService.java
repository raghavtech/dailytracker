package com.dailytracker.calendar;

import com.dailytracker.calendar.CalendarDtos.EventResponse;
import com.dailytracker.user.User;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;

/**
 * Reads calendar events for a window, expanding recurring events into concrete
 * occurrences that fall inside it. Only the master row is stored; occurrences are
 * generated on the fly so a weekly event doesn't need hundreds of rows.
 */
@Service
public class CalendarService {

    /** Safety cap so a malformed rule can never loop forever. */
    private static final int MAX_OCCURRENCES = 2000;

    private final CalendarEventRepository repository;

    public CalendarService(CalendarEventRepository repository) {
        this.repository = repository;
    }

    public List<EventResponse> forUser(User me, Instant from, Instant to) {
        List<EventResponse> out = new ArrayList<>();
        repository.findOneOffForUser(me, from, to).forEach(e -> out.add(EventResponse.of(e, me)));
        for (CalendarEvent master : repository.findRecurringForUser(me)) {
            expand(master, me, from, to, out);
        }
        out.sort(Comparator.comparing(EventResponse::startTime));
        return out;
    }

    public List<EventResponse> forUsers(User viewer, Collection<User> users, Instant from, Instant to) {
        List<EventResponse> out = new ArrayList<>();
        repository.findOneOffForUsers(users, from, to).forEach(e -> out.add(EventResponse.of(e, viewer)));
        for (CalendarEvent master : repository.findRecurringForUsers(users)) {
            expand(master, viewer, from, to, out);
        }
        out.sort(Comparator.comparing(EventResponse::startTime));
        return out;
    }

    /** Adds every occurrence of {@code master} overlapping [from, to] to {@code out}. */
    private void expand(CalendarEvent master, User viewer, Instant from, Instant to, List<EventResponse> out) {
        if (master.getStartTime() == null || master.getEndTime() == null) {
            return;
        }
        Duration duration = Duration.between(master.getStartTime(), master.getEndTime());
        Instant occStart = master.getStartTime();
        LocalDate until = master.getRecurrenceUntil();

        for (int i = 0; i < MAX_OCCURRENCES && occStart.isBefore(to); i++) {
            Instant occEnd = occStart.plus(duration);
            LocalDate occDate = occStart.atZone(ZoneOffset.UTC).toLocalDate();
            if (until != null && occDate.isAfter(until)) {
                break;
            }
            // Overlaps the window? (occStart already < to)
            if (occEnd.isAfter(from)) {
                out.add(EventResponse.of(master, viewer, occStart, occEnd));
            }
            occStart = next(occStart, master.getRecurrence());
        }
    }

    private Instant next(Instant current, CalendarEvent.Recurrence freq) {
        ZonedDateTime z = current.atZone(ZoneOffset.UTC);
        return switch (freq) {
            case DAILY -> z.plusDays(1).toInstant();
            case WEEKLY -> z.plusWeeks(1).toInstant();
            case MONTHLY -> z.plusMonths(1).toInstant();
            case YEARLY -> z.plusYears(1).toInstant();
            case NONE -> Instant.MAX; // shouldn't happen; ends the loop
        };
    }
}
