package com.dailytracker.brain;

import org.springframework.stereotype.Component;

/** Appends to the stream of consciousness. */
@Component
public class BrainLog {

    private final BrainEventRepository events;

    public BrainLog(BrainEventRepository events) {
        this.events = events;
    }

    public void log(Long ownerId, BrainEvent.Type type, Long thoughtId, String message) {
        events.save(new BrainEvent(ownerId, type, thoughtId, message));
    }

    static String quote(String title) {
        if (title == null) return "“untitled”";
        String t = title.length() > 70 ? title.substring(0, 67) + "…" : title;
        return "“" + t + "”";
    }
}
