package com.dailytracker.brain;

import com.dailytracker.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Dreaming: find pairs of memories that <em>partially</em> overlap — near-duplicates
 * produce nothing new, unrelated pairs produce nonsense — and ask the model to fuse
 * them into one new, specific idea. Pairs are favoured when they bridge different
 * regions, involve strong or currently-active memories, share neighbours without
 * being linked (open triads), or revive a fading memory.
 */
@Service
public class DreamService {

    private static final Logger log = LoggerFactory.getLogger(DreamService.class);

    /** Cosine sweet spot for fusion (MiniLM scale). */
    private static final double SWEET_CENTER = 0.33, SWEET_WIDTH = 0.2;
    /** An idea this close to something the user already has isn't new. */
    private static final double MAX_SIMILARITY_TO_EXISTING = 0.86;
    /** …and one this close to an earlier dream is a repeat. */
    private static final double MAX_SIMILARITY_TO_DREAM = 0.78;

    public record DreamIdea(String title, String idea, String whyNonObvious, String firstStep, int score) {
    }

    record Candidate(Thought a, Thought b, double score, double similarity) {
    }

    private static final String SYSTEM = """
            You are the dreaming mind inside one person's second brain. While they sleep, you take two of their own \
            memories that partially overlap and fuse them into ONE genuinely new idea for this specific person: a \
            hypothesis, an experiment, a project, a connection between people, or a decision.
            The idea must depend on the specifics of both memories — if it would still make sense with either memory \
            removed, it is not a fusion. No platitudes and no generic productivity advice.
            Be concrete and brief: title at most 8 words; idea 2–4 sentences; whyNonObvious 1–2 sentences on what \
            makes the combination surprising; firstStep one concrete action they could take this week.
            score is your honest 1–5 rating: 5 = surprising and actionable, 3 = plausible but predictable, 1 = forced.""";

    private final ThoughtRepository thoughts;
    private final SynapseRepository synapses;
    private final InsightRepository insights;
    private final UserRepository users;
    private final BrainIndex index;
    private final BrainGraph graph;
    private final BrainLinker linker;
    private final LlmService llm;
    private final BrainSettingsStore settings;
    private final ActivationEngine activation;
    private final BrainLog brainLog;
    /** Pairs the model found unpromising, so tonight's retry picks something else. */
    private final Map<Long, Set<String>> rejectedPairs = new ConcurrentHashMap<>();

    public DreamService(ThoughtRepository thoughts, SynapseRepository synapses, InsightRepository insights,
                        UserRepository users, BrainIndex index, BrainGraph graph, BrainLinker linker, LlmService llm,
                        BrainSettingsStore settings, ActivationEngine activation, BrainLog brainLog) {
        this.thoughts = thoughts;
        this.synapses = synapses;
        this.insights = insights;
        this.users = users;
        this.index = index;
        this.graph = graph;
        this.linker = linker;
        this.llm = llm;
        this.settings = settings;
        this.activation = activation;
        this.brainLog = brainLog;
    }

    /** Nightly dreaming: tries the best pairs until {@code count} ideas survive. Returns how many did. */
    public int dream(Long ownerId, int count) {
        BrainSettings s = settings.get(ownerId);
        int made = 0;
        for (Candidate c : candidates(ownerId, null, count * 3)) {
            if (made >= count) break;
            try {
                if (realize(ownerId, s, c, 3) != null) made++;
            } catch (LlmService.LlmException e) {
                log.warn("Dream aborted: {}", e.getMessage());
                break;
            }
        }
        return made;
    }

    /** Dreams on demand, seeded by one thought. Returns the new insight thought, or null if nothing worthwhile came. */
    public Thought dreamFrom(Long ownerId, Long thoughtId) {
        BrainSettings s = settings.get(ownerId);
        for (Candidate c : candidates(ownerId, thoughtId, 3)) {
            Thought t = realize(ownerId, s, c, 2);
            if (t != null) return t;
        }
        return null;
    }

    List<Candidate> candidates(Long ownerId, Long anchorId, int limit) {
        Instant now = Instant.now();
        List<Thought> pool = thoughts.findByOwnerId(ownerId).stream()
                .filter(t -> t.getEmbedding() != null && t.getSourceType() != BrainSourceType.INSIGHT)
                .sorted(Comparator.comparingDouble(Thought::getStrength).reversed())
                .limit(1200)
                .toList();
        Thought anchor = anchorId == null ? null
                : thoughts.findById(anchorId).filter(t -> t.getOwner().getId().equals(ownerId) && t.getEmbedding() != null).orElse(null);
        if (anchorId != null && anchor == null) return List.of();

        Map<Long, Set<Long>> adjacency = new HashMap<>();
        for (Synapse syn : synapses.findByOwnerId(ownerId)) {
            adjacency.computeIfAbsent(syn.getFromId(), x -> new HashSet<>()).add(syn.getToId());
            adjacency.computeIfAbsent(syn.getToId(), x -> new HashSet<>()).add(syn.getFromId());
        }
        Set<String> used = new HashSet<>(rejectedPairs.getOrDefault(ownerId, Set.of()));
        for (Insight i : insights.findByOwnerIdOrderByCreatedAtDesc(ownerId)) {
            List<Long> p = i.parents();
            if (p.size() == 2) used.add(pairKey(p.get(0), p.get(1)));
        }
        Map<Long, Double> act = activation.snapshot(ownerId);
        Map<Long, float[]> vec = new HashMap<>();
        for (Thought t : pool) vec.put(t.getId(), Vectors.fromBytes(t.getEmbedding()));
        if (anchor != null) vec.put(anchor.getId(), Vectors.fromBytes(anchor.getEmbedding()));

        PriorityQueue<Candidate> best = new PriorityQueue<>(Comparator.comparingDouble(Candidate::score));
        List<Thought> left = anchor != null ? List.of(anchor) : pool;
        for (int i = 0; i < left.size(); i++) {
            Thought a = left.get(i);
            for (int j = anchor != null ? 0 : i + 1; j < pool.size(); j++) {
                Thought b = pool.get(j);
                if (a.getId().equals(b.getId())) continue;
                if (a.getSourceType() == BrainSourceType.CONTACT && b.getSourceType() == BrainSourceType.CONTACT) continue;
                if (used.contains(pairKey(a.getId(), b.getId()))) continue;
                double sim = Vectors.dot(vec.get(a.getId()), vec.get(b.getId()));
                double sweet = 1 - Math.abs(sim - SWEET_CENTER) / SWEET_WIDTH;
                if (sweet <= 0) continue;
                boolean linked = adjacency.getOrDefault(a.getId(), Set.of()).contains(b.getId());
                boolean sameRegion = a.getRegionId() != null && a.getRegionId().equals(b.getRegionId());
                double score = sweet
                        * Math.sqrt(Math.max(0.15, a.getStrength()) * Math.max(0.15, b.getStrength()))
                        * (sameRegion ? 0.45 : 1.0)
                        * (1 + 0.4 * (act.getOrDefault(a.getId(), 0.0) + act.getOrDefault(b.getId(), 0.0)))
                        * (linked ? 0.6 : 1.0)
                        * typeFactor(a) * typeFactor(b);
                if (isFading(a, now) || isFading(b, now)) score *= 1.15;
                if (!linked) {
                    Set<Long> na = adjacency.getOrDefault(a.getId(), Set.of());
                    Set<Long> nb = adjacency.getOrDefault(b.getId(), Set.of());
                    if (na.stream().anyMatch(nb::contains)) score *= 1.25; // open triad
                }
                best.add(new Candidate(a, b, score, sim));
                if (best.size() > 400) best.poll();
            }
        }
        List<Candidate> sorted = new ArrayList<>(best);
        sorted.sort(Comparator.comparingDouble(Candidate::score).reversed());
        List<Candidate> out = new ArrayList<>();
        Set<Long> usedThoughts = new HashSet<>();
        for (Candidate c : sorted) {
            if (out.size() >= limit) break;
            // Nightly dreams should cover different memories; seeded dreams always include the anchor.
            if (anchor == null && (usedThoughts.contains(c.a().getId()) || usedThoughts.contains(c.b().getId()))) continue;
            usedThoughts.add(c.a().getId());
            usedThoughts.add(c.b().getId());
            out.add(c);
        }
        return out;
    }

    private Thought realize(Long ownerId, BrainSettings s, Candidate c, int minScore) {
        DreamIdea idea = llm.generate(s, SYSTEM, prompt(ownerId, c), DreamIdea.class);
        String key = pairKey(c.a().getId(), c.b().getId());
        if (idea == null || idea.title() == null || idea.title().isBlank() || idea.idea() == null || idea.score() < minScore) {
            rejectedPairs.computeIfAbsent(ownerId, x -> ConcurrentHashMap.newKeySet()).add(key);
            return null;
        }

        Thought t = new Thought();
        t.setOwner(users.getReferenceById(ownerId));
        t.setSourceType(BrainSourceType.INSIGHT);
        t.setTitle(BrainIngestService.truncate(idea.title().trim(), 500));
        t.setText(BrainIngestService.truncate(idea.idea().trim(), 8000));
        t.setSalience(0.5);
        t.setStrength(0.45);
        t.setStability(4);
        t.setLastRecalledAt(Instant.now());
        linker.encode(t);
        float[] v = Vectors.fromBytes(t.getEmbedding());
        List<BrainIndex.Hit> closest = index.nearest(ownerId, v, 1, -1, null);
        double maxSim = closest.isEmpty() ? 0 : closest.get(0).similarity();
        boolean echoesDream = index.entries(ownerId).stream()
                .anyMatch(e -> e.type() == BrainSourceType.INSIGHT && Vectors.dot(v, e.vector()) > MAX_SIMILARITY_TO_DREAM);
        if (maxSim > MAX_SIMILARITY_TO_EXISTING || echoesDream) {
            rejectedPairs.computeIfAbsent(ownerId, x -> ConcurrentHashMap.newKeySet()).add(key);
            return null;
        }
        t = thoughts.save(t);
        BrainLayout.placeInHippocampus(t);
        t = thoughts.save(t);
        linker.link(t);
        graph.link(ownerId, t.getId(), c.a().getId(), Synapse.Type.DERIVED, 0.85, "Dreamt from this");
        graph.link(ownerId, t.getId(), c.b().getId(), Synapse.Type.DERIVED, 0.85, "Dreamt from this");

        Insight insight = new Insight();
        insight.setOwnerId(ownerId);
        insight.setThoughtId(t.getId());
        insight.setParentIds(Math.min(c.a().getId(), c.b().getId()) + "," + Math.max(c.a().getId(), c.b().getId()));
        insight.setWhyNonObvious(BrainIngestService.truncate(idea.whyNonObvious(), 2000));
        insight.setFirstStep(BrainIngestService.truncate(idea.firstStep(), 1000));
        insight.setScore(Math.max(1, Math.min(5, idea.score())));
        insight.setNovelty(Math.round((1 - maxSim) * 1000) / 1000.0);
        insight.setGeneratedBy(llm.describe(s));
        insights.save(insight);

        brainLog.log(ownerId, BrainEvent.Type.DREAMT, t.getId(), "Dreamt " + BrainLog.quote(t.getTitle())
                + " from " + BrainLog.quote(c.a().getTitle()) + " + " + BrainLog.quote(c.b().getTitle()));
        activation.activate(ownerId, t.getId(), 0.7, ActivationEngine.Cause.SYSTEM);
        return t;
    }

    private String prompt(Long ownerId, Candidate c) {
        StringBuilder p = new StringBuilder();
        describe(p, "MEMORY A", c.a());
        describe(p, "MEMORY B", c.b());
        List<Long> focus = activation.top(ownerId, 5, 0.15).stream().map(Map.Entry::getKey).toList();
        List<Thought> focusThoughts = thoughts.findByOwnerIdAndIdIn(ownerId, focus);
        if (!focusThoughts.isEmpty()) {
            p.append("What they are focused on lately (context only): ");
            p.append(String.join("; ", focusThoughts.stream().map(Thought::getTitle).toList())).append("\n");
        }
        return p.toString();
    }

    private void describe(StringBuilder p, String label, Thought t) {
        String text = t.getText() == null ? "" : t.getText();
        if (text.length() > 1500) text = text.substring(0, 1500) + "…";
        p.append(label).append(" (").append(t.getSourceType().name().toLowerCase(Locale.ROOT)).append("): ")
                .append(t.getTitle()).append('\n').append(text).append("\n\n");
    }

    /** People and chores make thin fusion material on their own; ideas, notes and memories make rich material. */
    private static double typeFactor(Thought t) {
        return switch (t.getSourceType()) {
            case CONTACT -> 0.6;
            case TODO -> 0.85;
            default -> 1.0;
        };
    }

    private static boolean isFading(Thought t, Instant now) {
        return t.getStrength() >= 0.4 && t.retrievability(now) < 0.35;
    }

    static String pairKey(Long a, Long b) {
        return Math.min(a, b) + "," + Math.max(a, b);
    }
}
