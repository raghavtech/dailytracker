package com.dailytracker.brain;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

/**
 * Per-user in-memory copy of every thought's vector plus the few fields linking
 * needs. Brute-force cosine search is milliseconds at personal scale (tens of
 * thousands of 384-d vectors), so no vector database is required.
 */
@Component
public class BrainIndex {

    public record Entry(Long id, BrainSourceType type, String title, Set<String> tags, float[] vector) {
    }

    public record Hit(Long id, double similarity) {
    }

    private final ThoughtRepository thoughts;
    private final Map<Long, Map<Long, Entry>> byOwner = new ConcurrentHashMap<>();

    public BrainIndex(ThoughtRepository thoughts) {
        this.thoughts = thoughts;
    }

    public Collection<Entry> entries(Long ownerId) {
        return owner(ownerId).values();
    }

    public Entry get(Long ownerId, Long thoughtId) {
        return owner(ownerId).get(thoughtId);
    }

    public void put(Thought t) {
        float[] v = Vectors.fromBytes(t.getEmbedding());
        if (v == null) return;
        owner(t.getOwner().getId()).put(t.getId(), new Entry(t.getId(), t.getSourceType(), t.getTitle(), tagSet(t.getTags()), v));
    }

    public void remove(Long ownerId, Long thoughtId) {
        owner(ownerId).remove(thoughtId);
    }

    /** Most similar thoughts to {@code query}, best first. */
    public List<Hit> nearest(Long ownerId, float[] query, int k, double minSimilarity, Set<Long> exclude) {
        List<Hit> hits = new ArrayList<>();
        for (Entry e : owner(ownerId).values()) {
            if (exclude != null && exclude.contains(e.id())) continue;
            double sim = Vectors.dot(query, e.vector());
            if (sim >= minSimilarity) hits.add(new Hit(e.id(), sim));
        }
        hits.sort(Comparator.comparingDouble(Hit::similarity).reversed());
        return hits.size() > k ? new ArrayList<>(hits.subList(0, k)) : hits;
    }

    static Set<String> tagSet(String tags) {
        if (tags == null || tags.isBlank()) return Set.of();
        return Arrays.stream(tags.split(","))
                .map(s -> s.trim().toLowerCase(Locale.ROOT))
                .filter(s -> !s.isEmpty())
                .collect(Collectors.toUnmodifiableSet());
    }

    private Map<Long, Entry> owner(Long ownerId) {
        return byOwner.computeIfAbsent(ownerId, id -> {
            Map<Long, Entry> map = new ConcurrentHashMap<>();
            for (Thought t : thoughts.findByOwnerId(id)) {
                float[] v = Vectors.fromBytes(t.getEmbedding());
                if (v != null) map.put(t.getId(), new Entry(t.getId(), t.getSourceType(), t.getTitle(), tagSet(t.getTags()), v));
            }
            return map;
        });
    }
}
