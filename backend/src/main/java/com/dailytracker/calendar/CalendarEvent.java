package com.dailytracker.calendar;

import com.dailytracker.common.OwnedEntity;
import com.dailytracker.user.User;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

import java.time.Instant;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.Set;

/**
 * A scheduled event on the shared family calendar. The {@code owner} (inherited)
 * is the organizer. Participants are the invited family members. Every family
 * member can see everyone's events so schedules can be checked for conflicts.
 */
@Entity
@Table(name = "calendar_events")
public class CalendarEvent extends OwnedEntity {

    /** How the event repeats. NONE = a single, one-off event. */
    public enum Recurrence { NONE, DAILY, WEEKLY, MONTHLY, YEARLY }

    @NotBlank
    private String title;

    @Column(length = 4000)
    private String description;

    private String location;

    /** For a recurring event, this is the first occurrence and defines the time-of-day + duration. */
    private Instant startTime;

    private Instant endTime;

    private boolean allDay;

    @Enumerated(EnumType.STRING)
    private Recurrence recurrence = Recurrence.NONE;

    /** Optional last date a recurring event may occur on (inclusive). Null = repeat indefinitely. */
    private LocalDate recurrenceUntil;

    @JsonIgnore
    @ManyToMany(fetch = FetchType.EAGER)
    @JoinTable(name = "event_participants",
            joinColumns = @JoinColumn(name = "event_id"),
            inverseJoinColumns = @JoinColumn(name = "user_id"))
    private Set<User> participants = new HashSet<>();

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public String getLocation() {
        return location;
    }

    public void setLocation(String location) {
        this.location = location;
    }

    public Instant getStartTime() {
        return startTime;
    }

    public void setStartTime(Instant startTime) {
        this.startTime = startTime;
    }

    public Instant getEndTime() {
        return endTime;
    }

    public void setEndTime(Instant endTime) {
        this.endTime = endTime;
    }

    public boolean isAllDay() {
        return allDay;
    }

    public void setAllDay(boolean allDay) {
        this.allDay = allDay;
    }

    public Recurrence getRecurrence() {
        return recurrence;
    }

    public void setRecurrence(Recurrence recurrence) {
        this.recurrence = recurrence;
    }

    public LocalDate getRecurrenceUntil() {
        return recurrenceUntil;
    }

    public void setRecurrenceUntil(LocalDate recurrenceUntil) {
        this.recurrenceUntil = recurrenceUntil;
    }

    public Set<User> getParticipants() {
        return participants;
    }

    public void setParticipants(Set<User> participants) {
        this.participants = participants;
    }
}
