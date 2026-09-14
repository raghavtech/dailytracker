package com.dailytracker.brain;

import jakarta.persistence.PostPersist;
import jakarta.persistence.PostRemove;
import jakarta.persistence.PostUpdate;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

/**
 * JPA listener on every {@link BrainSource} entity. It only snapshots the change
 * into an event; {@link BrainIngestService} picks it up after the transaction
 * commits and does the (slow) embedding off the request thread.
 */
@Component
public class BrainSourceListener {

    private final ApplicationEventPublisher events;

    public BrainSourceListener(ApplicationEventPublisher events) {
        this.events = events;
    }

    @PostPersist
    @PostUpdate
    void changed(Object entity) {
        publish(entity, false);
    }

    @PostRemove
    void removed(Object entity) {
        publish(entity, true);
    }

    private void publish(Object entity, boolean removed) {
        if (!(entity instanceof BrainSource s) || s.getOwner() == null || s.getId() == null) return;
        events.publishEvent(new BrainSourceEvent(s.getOwner().getId(), s.brainType(), s.getId(),
                s.brainTitle(), s.brainText(), s.brainTags(), s.brainSalience(), removed));
    }

    /** Immutable snapshot of a source item at change time. */
    public record BrainSourceEvent(Long ownerId, BrainSourceType type, Long sourceId, String title,
                                   String text, String tags, double salience, boolean removed) {
    }
}
