package com.dailytracker.brain;

import com.dailytracker.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/** One entry in the stream of consciousness. */
@Entity
@Table(name = "brain_events", indexes = @Index(name = "idx_event_owner", columnList = "ownerId,id"))
public class BrainEvent extends BaseEntity {

    public enum Type { ENCODED, ACTIVATED, LINKED, DREAMT, CONSOLIDATED, FADING, FORGOTTEN }

    @Column(nullable = false)
    private Long ownerId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Type type;

    private Long thoughtId;

    @Column(length = 500)
    private String message;

    public BrainEvent() {
    }

    public BrainEvent(Long ownerId, Type type, Long thoughtId, String message) {
        this.ownerId = ownerId;
        this.type = type;
        this.thoughtId = thoughtId;
        this.message = message != null && message.length() > 500 ? message.substring(0, 497) + "…" : message;
    }

    public Long getOwnerId() { return ownerId; }
    public Type getType() { return type; }
    public Long getThoughtId() { return thoughtId; }
    public String getMessage() { return message; }
}
