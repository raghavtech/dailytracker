package com.dailytracker.brain;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;

/**
 * Consciousness as spreading activation. Touching a thought sets its activation to
 * ~1; energy flows to neighbours in proportion to synapse weight (damped per hop and
 * normalised by fan-out so hubs don't dominate) and decays with a 6-hour half-life.
 * The most active handful of thoughts is working memory.
 *
 * <p>Activation is kept in memory for speed and snapshotted to the database every
 * few minutes. Side effects that write (recall strengthening, Hebbian learning,
 * events) are handed to the single brain thread.
 */
@Component
public class ActivationEngine {

    private static final Logger log = LoggerFactory.getLogger(ActivationEngine.class);

    public enum Cause {
        /** The user did something with the thought. Counts as recall and drives Hebbian learning. */
        USER,
        /** Today's context (due todos, active goals). */
        AMBIENT,
        /** The brain itself (a new dream). */
        SYSTEM
    }

    private static final double HALF_LIFE_MS = Duration.ofHours(6).toMillis();
    private static final double SPREAD = 0.5;
    private static final int HOPS = 3;
    private static final double FLOOR = 0.02;
    private static final long HEBBIAN_WINDOW_MS = Duration.ofMinutes(30).toMillis();

    record Act(double value, long at) {
        double now(long nowMs) {
            return value * Math.pow(0.5, (nowMs - at) / HALF_LIFE_MS);
        }
    }

    record Touch(Long thoughtId, long at) {
    }

    private static final class State {
        final Map<Long, Act> acts = new ConcurrentHashMap<>();
        final Deque<Touch> recentTouches = new ArrayDeque<>();
        volatile boolean dirty;
    }

    private final SynapseRepository synapses;
    private final ThoughtRepository thoughts;
    private final BrainGraph graph;
    private final BrainLog brainLog;
    private final BrainSettingsStore settings;
    private final Executor brainExecutor;
    private final ObjectMapper json = new ObjectMapper();
    private final Map<Long, State> states = new ConcurrentHashMap<>();

    public ActivationEngine(SynapseRepository synapses, ThoughtRepository thoughts, BrainGraph graph,
                            BrainLog brainLog, BrainSettingsStore settings,
                            @Qualifier("brainExecutor") Executor brainExecutor) {
        this.synapses = synapses;
        this.thoughts = thoughts;
        this.graph = graph;
        this.brainLog = brainLog;
        this.settings = settings;
        this.brainExecutor = brainExecutor;
    }

    public void activate(Long ownerId, Long thoughtId, double strength, Cause cause) {
        State st = state(ownerId);
        long now = System.currentTimeMillis();
        bump(st, thoughtId, strength, now, true);

        // Spread outward, hop by hop.
        Map<Long, Double> frontier = Map.of(thoughtId, strength);
        java.util.Set<Long> visited = new java.util.HashSet<>(frontier.keySet());
        for (int hop = 0; hop < HOPS && !frontier.isEmpty(); hop++) {
            List<Synapse> links = synapses.touchingAny(frontier.keySet());
            Map<Long, Integer> degree = new HashMap<>();
            for (Synapse s : links) {
                degree.merge(s.getFromId(), 1, Integer::sum);
                degree.merge(s.getToId(), 1, Integer::sum);
            }
            Map<Long, Double> next = new HashMap<>();
            for (Synapse s : links) {
                for (Long src : new Long[]{s.getFromId(), s.getToId()}) {
                    Double energy = frontier.get(src);
                    if (energy == null) continue;
                    Long dst = s.other(src);
                    if (visited.contains(dst)) continue;
                    double add = energy * s.getWeight() * SPREAD / Math.sqrt(Math.max(1, degree.get(src)));
                    if (add >= FLOOR) next.merge(dst, add, Double::sum);
                }
            }
            for (Map.Entry<Long, Double> e : next.entrySet()) bump(st, e.getKey(), e.getValue(), now, false);
            visited.addAll(next.keySet());
            next.values().removeIf(v -> v < 0.05);
            frontier = next;
        }
        st.dirty = true;

        if (cause == Cause.USER) {
            List<Long> coActive = new ArrayList<>();
            synchronized (st.recentTouches) {
                st.recentTouches.removeIf(t -> now - t.at() > HEBBIAN_WINDOW_MS || t.thoughtId().equals(thoughtId));
                st.recentTouches.forEach(t -> coActive.add(t.thoughtId()));
                st.recentTouches.addFirst(new Touch(thoughtId, now));
                while (st.recentTouches.size() > 5) st.recentTouches.removeLast();
            }
            brainExecutor.execute(() -> recall(ownerId, thoughtId, coActive));
        }
    }

    /** Current activation of every thought above the floor. */
    public Map<Long, Double> snapshot(Long ownerId) {
        long now = System.currentTimeMillis();
        Map<Long, Double> out = new HashMap<>();
        for (Map.Entry<Long, Act> e : state(ownerId).acts.entrySet()) {
            double v = e.getValue().now(now);
            if (v >= FLOOR) out.put(e.getKey(), v);
        }
        return out;
    }

    public double of(Long ownerId, Long thoughtId) {
        Act a = state(ownerId).acts.get(thoughtId);
        return a == null ? 0 : a.now(System.currentTimeMillis());
    }

    /** Working memory: the {@code n} most active thoughts above {@code min}. */
    public List<Map.Entry<Long, Double>> top(Long ownerId, int n, double min) {
        return snapshot(ownerId).entrySet().stream()
                .filter(e -> e.getValue() >= min)
                .sorted(Map.Entry.<Long, Double>comparingByValue(Comparator.reverseOrder()))
                .limit(n)
                .toList();
    }

    public void forget(Long ownerId, Long thoughtId) {
        state(ownerId).acts.remove(thoughtId);
    }

    private void bump(State st, Long id, double add, long now, boolean replace) {
        st.acts.compute(id, (k, old) -> {
            double current = old == null ? 0 : old.now(now);
            double value = replace ? Math.max(current, add) : Math.min(1, current + add);
            return new Act(value, now);
        });
    }

    /** Runs on the brain thread: strengthens the recalled memory and wires it to what was co-active. */
    private void recall(Long ownerId, Long thoughtId, List<Long> coActive) {
        thoughts.findById(thoughtId).ifPresent(t -> {
            Instant now = Instant.now();
            Instant last = t.getLastRecalledAt();
            if (last == null || Duration.between(last, now).toMinutes() >= 30) {
                double gapDays = last == null ? 1 : Duration.between(last, now).toHours() / 24.0;
                t.setStrength(Math.min(1, t.getStrength() + 0.12 * (1 - t.getStrength())));
                // Spacing effect: recalls after a real gap stabilise the memory far more than cramming.
                t.setStability(Math.min(365, Math.max(1, t.getStability()) * (gapDays >= 1 ? 1.8 : 1.1)));
                t.setRecallCount(t.getRecallCount() + 1);
                t.setLastRecalledAt(now);
                thoughts.save(t);
            }
            for (Long other : coActive) graph.reinforce(ownerId, thoughtId, other);
            brainLog.log(ownerId, BrainEvent.Type.ACTIVATED, thoughtId, "Thinking about " + BrainLog.quote(t.getTitle()));
        });
    }

    private State state(Long ownerId) {
        return states.computeIfAbsent(ownerId, this::restore);
    }

    private State restore(Long ownerId) {
        State st = new State();
        try {
            String raw = settings.get(ownerId).getActivationJson();
            if (raw != null && !raw.isBlank()) {
                Map<Long, double[]> saved = json.readValue(raw, new TypeReference<>() {});
                saved.forEach((id, va) -> st.acts.put(id, new Act(va[0], (long) va[1])));
            }
        } catch (Exception e) {
            log.warn("Could not restore activation for user {}: {}", ownerId, e.toString());
        }
        return st;
    }

    @Scheduled(fixedDelay = 180_000, initialDelay = 180_000)
    @PreDestroy
    public void persist() {
        long now = System.currentTimeMillis();
        states.forEach((ownerId, st) -> {
            if (!st.dirty) return;
            st.dirty = false;
            Map<Long, double[]> out = new HashMap<>();
            st.acts.entrySet().removeIf(e -> e.getValue().now(now) < FLOOR);
            st.acts.forEach((id, a) -> out.put(id, new double[]{a.value(), a.at()}));
            try {
                BrainSettings s = settings.get(ownerId);
                s.setActivationJson(json.writeValueAsString(out));
                settings.save(s);
            } catch (Exception e) {
                log.warn("Could not persist activation for user {}: {}", ownerId, e.toString());
            }
        });
    }
}
