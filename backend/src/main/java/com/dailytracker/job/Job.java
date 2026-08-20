package com.dailytracker.job;

import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;

/** A background task (e.g. a large delete) tracked in memory so clients can poll its progress. */
public class Job {

    public enum Type { DELETE, UPLOAD, ORGANIZE, TRANSCODE }

    public enum State { RUNNING, DONE, FAILED }

    private final String id;
    private final Long ownerId;
    private final Type type;
    private volatile int total;
    private final AtomicInteger done = new AtomicInteger(0);
    private volatile State state = State.RUNNING;
    private volatile String message;
    private final Instant createdAt = Instant.now();
    private volatile Instant finishedAt;

    public Job(String id, Long ownerId, Type type, int total) {
        this.id = id;
        this.ownerId = ownerId;
        this.type = type;
        this.total = total;
    }

    public void incrementDone() { done.incrementAndGet(); }

    public void finish(State finalState, String message) {
        this.state = finalState;
        this.message = message;
        this.finishedAt = Instant.now();
    }

    public boolean isTerminal() { return state != State.RUNNING; }

    public String getId() { return id; }
    public Long getOwnerId() { return ownerId; }
    public Type getType() { return type; }
    public int getTotal() { return total; }
    public void setTotal(int total) { this.total = total; }
    public int getDone() { return done.get(); }
    public State getState() { return state; }
    public String getMessage() { return message; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getFinishedAt() { return finishedAt; }
}
