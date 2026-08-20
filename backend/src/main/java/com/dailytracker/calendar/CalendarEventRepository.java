package com.dailytracker.calendar;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;

public interface CalendarEventRepository extends JpaRepository<CalendarEvent, Long> {

    /** One-off events the user organizes or is invited to, overlapping [from, to]. */
    @Query("select distinct e from CalendarEvent e left join e.participants p "
            + "where e.recurrence = com.dailytracker.calendar.CalendarEvent$Recurrence.NONE "
            + "and (e.owner = :user or p = :user) "
            + "and e.startTime < :to and e.endTime > :from order by e.startTime")
    List<CalendarEvent> findOneOffForUser(@Param("user") User user,
                                          @Param("from") Instant from, @Param("to") Instant to);

    /** All recurring master events the user organizes or is invited to (expanded in code). */
    @Query("select distinct e from CalendarEvent e left join e.participants p "
            + "where e.recurrence <> com.dailytracker.calendar.CalendarEvent$Recurrence.NONE "
            + "and (e.owner = :user or p = :user)")
    List<CalendarEvent> findRecurringForUser(@Param("user") User user);

    @Query("select distinct e from CalendarEvent e left join e.participants p "
            + "where e.recurrence = com.dailytracker.calendar.CalendarEvent$Recurrence.NONE "
            + "and (e.owner in :users or p in :users) "
            + "and e.startTime < :to and e.endTime > :from order by e.startTime")
    List<CalendarEvent> findOneOffForUsers(@Param("users") Collection<User> users,
                                           @Param("from") Instant from, @Param("to") Instant to);

    @Query("select distinct e from CalendarEvent e left join e.participants p "
            + "where e.recurrence <> com.dailytracker.calendar.CalendarEvent$Recurrence.NONE "
            + "and (e.owner in :users or p in :users)")
    List<CalendarEvent> findRecurringForUsers(@Param("users") Collection<User> users);
}
