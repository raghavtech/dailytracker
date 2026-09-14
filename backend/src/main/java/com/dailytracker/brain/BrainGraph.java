package com.dailytracker.brain;

import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Creates, merges and reinforces synapses. One row per thought pair; the strongest kind wins the type. */
@Component
public class BrainGraph {

    private final SynapseRepository synapses;

    public BrainGraph(SynapseRepository synapses) {
        this.synapses = synapses;
    }

    /**
     * Upserts the link between {@code a} and {@code b}. An existing link keeps the
     * higher-priority type (EXPLICIT > DERIVED > ENTITY > HEBBIAN > SEMANTIC), the
     * larger weight, and accumulates reasons.
     */
    public Synapse link(Long ownerId, Long a, Long b, Synapse.Type type, double weight, String reason) {
        if (a.equals(b)) return null;
        Long from = Math.min(a, b);
        Long to = Math.max(a, b);
        Synapse s = synapses.findFirstByFromIdAndToId(from, to).orElse(null);
        if (s == null) {
            s = new Synapse();
            s.setOwnerId(ownerId);
            s.setFromId(from);
            s.setToId(to);
            s.setType(type);
            s.setWeight(clamp(weight));
            s.setReason(reason);
        } else {
            if (type.ordinal() > s.getType().ordinal()) s.setType(type);
            s.setWeight(clamp(Math.max(s.getWeight(), weight)));
            s.setReason(mergeReasons(s.getReason(), reason));
        }
        return synapses.save(s);
    }

    /** Hebbian learning: thoughts that fire together wire together. */
    public void reinforce(Long ownerId, Long a, Long b) {
        if (a.equals(b)) return;
        Synapse s = synapses.findFirstByFromIdAndToId(Math.min(a, b), Math.max(a, b)).orElse(null);
        if (s == null) {
            s = link(ownerId, a, b, Synapse.Type.HEBBIAN, 0.3, "Thought about together");
        } else {
            s.setWeight(clamp(s.getWeight() + 0.1 * (1 - s.getWeight())));
            s.setReason(mergeReasons(s.getReason(), "Thought about together"));
        }
        s.setFireCount(s.getFireCount() + 1);
        s.setLastFiredAt(Instant.now());
        synapses.save(s);
    }

    /** Drops links that were derived from a thought's content (before it is re-encoded). */
    public void unlinkContentDerived(Long thoughtId) {
        List<Synapse> stale = synapses.touching(thoughtId).stream()
                .filter(s -> s.getType() == Synapse.Type.SEMANTIC || s.getType() == Synapse.Type.ENTITY)
                .toList();
        synapses.deleteAll(stale);
    }

    private static String mergeReasons(String existing, String added) {
        Set<String> parts = new LinkedHashSet<>();
        for (String r : new String[]{existing, added}) {
            if (r == null) continue;
            for (String p : r.split(" · ")) if (!p.isBlank()) parts.add(p.trim());
        }
        String joined = String.join(" · ", parts);
        return joined.length() > 500 ? joined.substring(0, 499) : joined;
    }

    private static double clamp(double w) {
        return Math.max(0, Math.min(1, w));
    }
}
