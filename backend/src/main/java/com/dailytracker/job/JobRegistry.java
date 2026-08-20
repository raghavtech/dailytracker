package com.dailytracker.job;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** In-memory store of background jobs. Jobs survive client navigation but not a server restart. */
@Component
public class JobRegistry {

    /** How long a finished job stays queryable before it is pruned. */
    private static final Duration RETENTION = Duration.ofMinutes(15);

    private final ConcurrentHashMap<String, Job> jobs = new ConcurrentHashMap<>();

    public Job create(Long ownerId, Job.Type type, int total) {
        prune();
        Job job = new Job(UUID.randomUUID().toString().replace("-", ""), ownerId, type, total);
        jobs.put(job.getId(), job);
        return job;
    }

    public Job get(String id) {
        return jobs.get(id);
    }

    /** Running (or recently finished) jobs owned by the user, newest first. */
    public List<Job> forOwner(Long ownerId) {
        prune();
        return jobs.values().stream()
                .filter(j -> j.getOwnerId().equals(ownerId))
                .sorted((a, b) -> b.getCreatedAt().compareTo(a.getCreatedAt()))
                .toList();
    }

    private void prune() {
        Instant cutoff = Instant.now().minus(RETENTION);
        jobs.values().removeIf(j -> j.isTerminal() && j.getFinishedAt() != null
                && j.getFinishedAt().isBefore(cutoff));
    }
}
