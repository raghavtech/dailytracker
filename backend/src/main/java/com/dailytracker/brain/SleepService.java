package com.dailytracker.brain;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.stream.Collectors;

/**
 * The nightly consolidation cycle:
 * <ol>
 *   <li>unused associative links weaken, and the weakest are pruned;</li>
 *   <li>thoughts are re-clustered into topic regions (spherical k-means), keeping
 *       each region's identity, colour and place in the brain across nights;</li>
 *   <li>regions are named (by the model when enabled, else by distinctive keywords);</li>
 *   <li>every thought gets a stable 3D position inside its region — new thoughts
 *       leave the hippocampus;</li>
 *   <li>fading memories are noticed, the brain dreams, and a morning brief is written.</li>
 * </ol>
 */
@Service
public class SleepService {

    private static final Logger log = LoggerFactory.getLogger(SleepService.class);
    private static final int MAX_REGIONS = BrainLayout.SLOTS.length;

    private final ThoughtRepository thoughts;
    private final SynapseRepository synapses;
    private final RegionRepository regions;
    private final InsightRepository insights;
    private final BrainEventRepository events;
    private final BrainSettingsStore settings;
    private final LlmService llm;
    private final DreamService dreams;
    private final ActivationEngine activation;
    private final BrainLog brainLog;
    private final Executor brainExecutor;
    private final Set<Long> sleeping = ConcurrentHashMap.newKeySet();

    public SleepService(ThoughtRepository thoughts, SynapseRepository synapses, RegionRepository regions,
                        InsightRepository insights, BrainEventRepository events, BrainSettingsStore settings,
                        LlmService llm, DreamService dreams, ActivationEngine activation, BrainLog brainLog,
                        @Qualifier("brainExecutor") Executor brainExecutor) {
        this.thoughts = thoughts;
        this.synapses = synapses;
        this.regions = regions;
        this.insights = insights;
        this.events = events;
        this.settings = settings;
        this.llm = llm;
        this.dreams = dreams;
        this.activation = activation;
        this.brainLog = brainLog;
        this.brainExecutor = brainExecutor;
    }

    public boolean isSleeping(Long ownerId) {
        return sleeping.contains(ownerId);
    }

    /** Queues a sleep on the brain thread. Returns false if one is already running. */
    public boolean requestSleep(Long ownerId) {
        if (!sleeping.add(ownerId)) return false;
        brainExecutor.execute(() -> {
            try {
                consolidate(ownerId, true);
            } catch (Exception e) {
                log.error("Sleep failed for user {}", ownerId, e);
            } finally {
                sleeping.remove(ownerId);
            }
        });
        return true;
    }

    /** Sleeps synchronously; caller must already be on the brain thread. */
    public void sleep(Long ownerId, boolean dream) {
        sleeping.add(ownerId);
        try {
            consolidate(ownerId, dream);
        } finally {
            sleeping.remove(ownerId);
        }
    }

    @Scheduled(cron = "${dailytracker.brain.sleep-cron:0 30 3 * * *}")
    public void nightly() {
        thoughts.findOwnerIds().forEach(this::requestSleep);
    }

    private void consolidate(Long ownerId, boolean dream) {
        Instant now = Instant.now();
        List<Thought> all = thoughts.findByOwnerId(ownerId);
        Map<Long, Thought> byId = all.stream().collect(Collectors.toMap(Thought::getId, t -> t));
        int newcomers = (int) all.stream().filter(t -> t.getRegionId() == null).count();

        int pruned = decayAndPrune(ownerId, byId, now);

        List<Thought> encoded = all.stream().filter(t -> t.getEmbedding() != null).toList();
        List<Region> kept = encoded.isEmpty() ? List.of() : cluster(ownerId, encoded);
        thoughts.saveAll(all);

        List<Thought> fading = all.stream()
                .filter(t -> t.getSourceType() != BrainSourceType.INSIGHT && t.getStrength() >= 0.4 && t.retrievability(now) < 0.3)
                .sorted(Comparator.comparingDouble(Thought::getStrength).reversed())
                .limit(3).toList();
        for (Thought t : fading) {
            long days = Duration.between(t.getLastRecalledAt() == null ? t.getCreatedAt() : t.getLastRecalledAt(), now).toDays();
            brainLog.log(ownerId, BrainEvent.Type.FADING, t.getId(), "Fading: " + BrainLog.quote(t.getTitle()) + " — untouched for " + days + " days");
        }

        BrainSettings s = settings.get(ownerId);
        int dreamt = 0;
        if (dream && llm.enabled(s)) {
            try {
                dreamt = dreams.dream(ownerId, 3);
            } catch (Exception e) {
                log.warn("Dreaming failed for user {}: {}", ownerId, e.toString());
            }
        }
        writeBrief(ownerId, s, kept, fading);

        s = settings.get(ownerId);
        s.setLastSleepAt(now);
        settings.save(s);
        events.trim(ownerId, 400);
        brainLog.log(ownerId, BrainEvent.Type.CONSOLIDATED, null, String.format(
                "Slept: %d regions · %d new thoughts consolidated · %d weak links pruned · %d dreams",
                kept.size(), newcomers, pruned, dreamt));
    }

    // ----- 1. Synaptic decay -----

    private int decayAndPrune(Long ownerId, Map<Long, Thought> byId, Instant now) {
        int pruned = 0;
        List<Synapse> changed = new ArrayList<>();
        List<Synapse> dead = new ArrayList<>();
        for (Synapse s : synapses.findByOwnerId(ownerId)) {
            Thought a = byId.get(s.getFromId()), b = byId.get(s.getToId());
            if (a == null || b == null) {
                dead.add(s);
                continue;
            }
            if (!s.getType().prunable()) continue;
            if (s.getLastFiredAt() != null && Duration.between(s.getLastFiredAt(), now).toHours() < 24) continue;
            // Co-activation links fade unless used; similarity links only fade between memories that are themselves fading.
            boolean faded = a.retrievability(now) < 0.3 && b.retrievability(now) < 0.3;
            if (s.getType() == Synapse.Type.HEBBIAN || faded) {
                s.setWeight(s.getWeight() * 0.95);
                if (s.getWeight() < 0.12) dead.add(s);
                else changed.add(s);
            }
        }
        pruned = dead.size();
        synapses.saveAll(changed);
        synapses.deleteAll(dead);
        return pruned;
    }

    // ----- 2–4. Regions -----

    private List<Region> cluster(Long ownerId, List<Thought> encoded) {
        int n = encoded.size();
        float[][] vecs = encoded.stream().map(t -> Vectors.fromBytes(t.getEmbedding())).toArray(float[][]::new);
        int k = n < 8 ? 1 : (int) Math.max(2, Math.min(MAX_REGIONS, Math.round(Math.sqrt(n / 2.5))));
        int[] assign = kmeans(vecs, k, 42L + ownerId);
        float[][] centroids = centroids(vecs, assign, k);

        List<List<Integer>> members = new ArrayList<>();
        for (int c = 0; c < k; c++) members.add(new ArrayList<>());
        for (int i = 0; i < n; i++) members.get(assign[i]).add(i);

        // Match to yesterday's regions so identity, colour and position persist.
        List<Region> previous = regions.findByOwnerIdOrderBySizeDesc(ownerId);
        Region[] regionOf = new Region[k];
        record Match(int cluster, Region region, double sim) {
        }
        List<Match> matches = new ArrayList<>();
        for (int c = 0; c < k; c++) {
            if (members.get(c).isEmpty()) continue;
            for (Region r : previous) {
                float[] rc = Vectors.fromBytes(r.getCentroid());
                if (rc != null) matches.add(new Match(c, r, Vectors.dot(centroids[c], rc)));
            }
        }
        matches.sort(Comparator.comparingDouble(Match::sim).reversed());
        Set<Long> reused = new HashSet<>();
        for (Match m : matches) {
            if (m.sim() < 0.7 || regionOf[m.cluster()] != null || reused.contains(m.region().getId())) continue;
            regionOf[m.cluster()] = m.region();
            reused.add(m.region().getId());
        }
        regions.deleteAll(previous.stream().filter(r -> !reused.contains(r.getId())).toList());

        Set<String> usedColors = new HashSet<>();
        Set<Integer> usedSlots = new HashSet<>();
        for (Region r : regionOf) {
            if (r == null) continue;
            usedColors.add(r.getColor());
            usedSlots.add(r.getSlot());
        }
        Integer[] order = new Integer[k];
        for (int c = 0; c < k; c++) order[c] = c;
        Arrays.sort(order, (a, b) -> members.get(b).size() - members.get(a).size());

        String[] keywordsOf = keywords(encoded, members);
        boolean[] needsName = new boolean[k];
        for (int c : order) {
            if (members.get(c).isEmpty()) continue;
            Region r = regionOf[c];
            if (r == null) {
                r = new Region();
                r.setOwnerId(ownerId);
                r.setColor(Arrays.stream(BrainLayout.COLORS).filter(col -> !usedColors.contains(col)).findFirst()
                        .orElse(BrainLayout.COLORS[c % BrainLayout.COLORS.length]));
                usedColors.add(r.getColor());
                r.setSlot(pickSlot(c, centroids, regionOf, usedSlots));
                usedSlots.add(r.getSlot());
                regionOf[c] = r;
                needsName[c] = true;
            } else {
                // Keyword-derived labels follow the keywords (and get a proper name once a model is on); model names stick.
                needsName[c] = r.getLabel() == null || r.getLabel().equals(fallbackLabel(r.getKeywords()));
            }
            r.setKeywords(keywordsOf[c]);
            if (r.getLabel() == null || needsName[c]) r.setLabel(fallbackLabel(keywordsOf[c]));
            r.setSize(members.get(c).size());
            r.setCentroid(Vectors.toBytes(centroids[c]));
            regionOf[c] = regions.save(r);
        }
        nameWithModel(ownerId, encoded, members, regionOf, needsName);

        for (int c = 0; c < k; c++) {
            if (members.get(c).isEmpty()) continue;
            layoutRegion(encoded, vecs, members.get(c), centroids[c], regionOf[c]);
        }
        return Arrays.stream(regionOf).filter(Objects::nonNull).toList();
    }

    /** Spherical k-means with deterministic k-means++ seeding. */
    static int[] kmeans(float[][] v, int k, long seed) {
        int n = v.length;
        int[] assign = new int[n];
        if (k <= 1) return assign;
        Random rnd = new Random(seed);
        float[][] c = new float[k][];
        c[0] = v[rnd.nextInt(n)].clone();
        double[] d = new double[n];
        for (int j = 1; j < k; j++) {
            double sum = 0;
            for (int i = 0; i < n; i++) {
                double best = Double.MAX_VALUE;
                for (int m = 0; m < j; m++) best = Math.min(best, 1 - Vectors.dot(v[i], c[m]));
                d[i] = best * best;
                sum += d[i];
            }
            double r = rnd.nextDouble() * sum;
            int pick = n - 1;
            for (int i = 0; i < n; i++) {
                r -= d[i];
                if (r <= 0) {
                    pick = i;
                    break;
                }
            }
            c[j] = v[pick].clone();
        }
        for (int iter = 0; iter < 40; iter++) {
            boolean moved = false;
            for (int i = 0; i < n; i++) {
                int best = 0;
                double bestSim = -2;
                for (int m = 0; m < k; m++) {
                    double s = Vectors.dot(v[i], c[m]);
                    if (s > bestSim) {
                        bestSim = s;
                        best = m;
                    }
                }
                if (assign[i] != best) {
                    assign[i] = best;
                    moved = true;
                }
            }
            c = centroids(v, assign, k);
            if (!moved && iter > 0) break;
        }
        return assign;
    }

    static float[][] centroids(float[][] v, int[] assign, int k) {
        int dim = v[0].length;
        float[][] c = new float[k][dim];
        for (int i = 0; i < v.length; i++) for (int j = 0; j < dim; j++) c[assign[i]][j] += v[i][j];
        for (int m = 0; m < k; m++) c[m] = Vectors.normalize(c[m]);
        return c;
    }

    /**
     * Free slot for a new region: regions more alike than average sit closer, less alike sit further
     * apart, and every region keeps some distance from the rest so the whole brain lights up.
     */
    private static int pickSlot(int cluster, float[][] centroids, Region[] regionOf, Set<Integer> usedSlots) {
        double meanSim = 0;
        int pairs = 0;
        for (int a = 0; a < centroids.length; a++) {
            for (int b = a + 1; b < centroids.length; b++) {
                meanSim += Vectors.dot(centroids[a], centroids[b]);
                pairs++;
            }
        }
        meanSim = pairs == 0 ? 0 : meanSim / pairs;
        int best = -1;
        double bestCost = Double.MAX_VALUE;
        for (int slot = 0; slot < BrainLayout.SLOTS.length; slot++) {
            if (usedSlots.contains(slot)) continue;
            double cost = slot * 0.001;
            double nearest = Double.MAX_VALUE;
            for (int other = 0; other < regionOf.length; other++) {
                if (other == cluster || regionOf[other] == null) continue;
                double dist = BrainLayout.slotDistance(slot, regionOf[other].getSlot());
                cost += (Vectors.dot(centroids[cluster], centroids[other]) - meanSim) * dist;
                nearest = Math.min(nearest, dist);
            }
            if (nearest != Double.MAX_VALUE) cost -= 0.35 * nearest;
            if (cost < bestCost) {
                bestCost = cost;
                best = slot;
            }
        }
        return Math.max(best, 0);
    }

    private static final Set<String> STOP = Set.of(
            "about", "above", "after", "again", "against", "also", "because", "been", "before", "being", "below", "between",
            "both", "could", "does", "doing", "done", "down", "during", "each", "even", "every", "from", "further", "have",
            "having", "here", "into", "just", "like", "more", "most", "much", "must", "only", "other", "over", "same",
            "should", "some", "such", "than", "that", "their", "them", "then", "there", "these", "they", "thing", "things",
            "this", "those", "through", "under", "until", "very", "want", "what", "when", "where", "which", "while", "will",
            "with", "would", "your", "yours", "make", "made", "need", "next", "week", "today", "todo", "status",
            "priority", "medium", "high", "progress", "active", "target", "source", "shelf", "area", "https", "http", "www",
            "html", "com", "org", "notes", "note", "using", "used", "idea", "ideas", "really", "still", "maybe", "work");

    private static String[] keywords(List<Thought> encoded, List<List<Integer>> members) {
        int k = members.size();
        List<Map<String, Integer>> tf = new ArrayList<>();
        Map<String, Integer> df = new HashMap<>();
        for (List<Integer> group : members) {
            Map<String, Integer> counts = new HashMap<>();
            for (int i : group) {
                Thought t = encoded.get(i);
                String text = (t.getTitle() + " " + Objects.toString(t.getTags(), "") + " "
                        + (t.getText() == null ? "" : t.getText().substring(0, Math.min(400, t.getText().length()))));
                Set<String> words = new HashSet<>();
                for (String w : text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")) {
                    if (w.length() >= 4 && !STOP.contains(w) && !w.chars().allMatch(Character::isDigit)) words.add(w);
                }
                words.forEach(w -> counts.merge(w, 1, Integer::sum));
            }
            tf.add(counts);
            counts.keySet().forEach(w -> df.merge(w, 1, Integer::sum));
        }
        String[] out = new String[k];
        for (int c = 0; c < k; c++) {
            Map<String, Integer> counts = tf.get(c);
            out[c] = counts.entrySet().stream()
                    .sorted(Comparator.<Map.Entry<String, Integer>>comparingDouble(
                            e -> -e.getValue() * Math.log(1 + (double) k / df.get(e.getKey()))).thenComparing(Map.Entry::getKey))
                    .limit(4).map(Map.Entry::getKey).collect(Collectors.joining(","));
        }
        return out;
    }

    private static String fallbackLabel(String keywords) {
        if (keywords == null || keywords.isBlank()) return "Unsorted";
        return Arrays.stream(keywords.split(",")).limit(2)
                .map(w -> Character.toUpperCase(w.charAt(0)) + w.substring(1))
                .collect(Collectors.joining(" & "));
    }

    public record RegionName(String label) {
    }

    /** One small call per region: small local models mix up cluster indices when asked to name many at once. */
    private void nameWithModel(Long ownerId, List<Thought> encoded, List<List<Integer>> members,
                               Region[] regionOf, boolean[] needsName) {
        BrainSettings s = settings.get(ownerId);
        if (!llm.enabled(s)) return;
        for (int c = 0; c < members.size(); c++) {
            if (!needsName[c] || regionOf[c] == null) continue;
            StringBuilder prompt = new StringBuilder("Distinctive words: ")
                    .append(regionOf[c].getKeywords().replace(",", ", ")).append("\nThoughts in this cluster:\n");
            members.get(c).stream().limit(14).forEach(i -> prompt.append("- ").append(encoded.get(i).getTitle()).append('\n'));
            try {
                RegionName name = llm.generate(s,
                        "You name one region of a person's mind map. Give a 1–3 word label that a thoughtful person would "
                                + "recognise as the common theme of the listed thoughts (e.g. \"Quantum Computing\", "
                                + "\"Family\", \"Running & Health\"). Stay literal to the titles and distinctive words. "
                                + "Title Case, no quotes.",
                        prompt.toString(), RegionName.class);
                if (name.label() != null && !name.label().isBlank()) {
                    String label = titleCaseIfShouting(name.label().trim().replaceAll("^\"|\"$", ""));
                    regionOf[c].setLabel(label.length() > 40 ? label.substring(0, 40) : label);
                    regions.save(regionOf[c]);
                }
            } catch (Exception e) {
                log.warn("Region naming failed: {}", e.toString());
                return;
            }
        }
    }

    private static String titleCaseIfShouting(String label) {
        if (!label.equals(label.toUpperCase(Locale.ROOT))) return label;
        return Arrays.stream(label.toLowerCase(Locale.ROOT).split(" "))
                .map(w -> w.isEmpty() ? w : Character.toUpperCase(w.charAt(0)) + w.substring(1))
                .collect(Collectors.joining(" "));
    }

    /** Places each member around its region's anchor along the cluster's three principal directions. */
    private static void layoutRegion(List<Thought> encoded, float[][] vecs, List<Integer> group, float[] centroid, Region region) {
        double[] anchor = BrainLayout.SLOTS[region.getSlot()];
        int m = group.size(), dim = centroid.length;
        double radius = Math.min(0.26, 0.09 + 0.035 * Math.sqrt(m));
        double[][] diffs = new double[m][dim];
        for (int i = 0; i < m; i++) for (int j = 0; j < dim; j++) diffs[i][j] = vecs[group.get(i)][j] - centroid[j];

        double[][] proj = new double[m][3];
        Random rnd = new Random(region.getSlot() * 31L + m);
        for (int comp = 0; comp < 3 && m > 1; comp++) {
            double[] u = new double[dim];
            for (int j = 0; j < dim; j++) u[j] = rnd.nextGaussian();
            for (int iter = 0; iter < 25; iter++) {
                double[] next = new double[dim];
                for (double[] d : diffs) {
                    double p = 0;
                    for (int j = 0; j < dim; j++) p += d[j] * u[j];
                    for (int j = 0; j < dim; j++) next[j] += d[j] * p;
                }
                double norm = 0;
                for (double x : next) norm += x * x;
                norm = Math.sqrt(norm);
                if (norm < 1e-9) break;
                for (int j = 0; j < dim; j++) u[j] = next[j] / norm;
            }
            for (int i = 0; i < m; i++) {
                double p = 0;
                for (int j = 0; j < dim; j++) p += diffs[i][j] * u[j];
                proj[i][comp] = p;
                for (int j = 0; j < dim; j++) diffs[i][j] -= p * u[j];
            }
        }
        double[] norms = Arrays.stream(proj).mapToDouble(p -> Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2])).sorted().toArray();
        double scale = m > 1 ? Math.max(1e-6, norms[(int) Math.floor((norms.length - 1) * 0.9)]) : 1;

        for (int i = 0; i < m; i++) {
            Thought t = encoded.get(group.get(i));
            // Longest spread along front/back, then vertical, narrowest across.
            double dz = proj[i][0] / scale * radius, dy = proj[i][1] / scale * radius * 0.85, dx = proj[i][2] / scale * radius * 0.7;
            double len = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (len > radius * 1.15) {
                double f = radius * 1.15 / len;
                dx *= f;
                dy *= f;
                dz *= f;
            }
            long id = t.getId();
            double x = anchor[0] + dx + BrainLayout.hash(id, 7) * 0.02;
            double y = anchor[1] + dy + BrainLayout.hash(id, 8) * 0.02;
            double z = anchor[2] + dz + BrainLayout.hash(id, 9) * 0.02;
            double[] p = BrainLayout.clampInside(x, y, z);
            // Stay in the anchor's hemisphere.
            double side = Math.signum(anchor[0]);
            p[0] = side * Math.max(0.05, side * p[0]);
            t.setX(p[0]);
            t.setY(p[1]);
            t.setZ(p[2]);
            t.setRegionId(region.getId());
        }
    }

    // ----- 5. Morning brief -----

    public record Brief(String headline, String body) {
    }

    private void writeBrief(Long ownerId, BrainSettings s, List<Region> kept, List<Thought> fading) {
        if (!llm.enabled(s)) return;
        StringBuilder p = new StringBuilder();
        p.append("Regions of their mind (size): ")
                .append(kept.stream().map(r -> r.getLabel() + " (" + r.getSize() + ")").collect(Collectors.joining(", ")))
                .append("\n\nWhat they were thinking about most recently:\n");
        List<Long> focusIds = activation.top(ownerId, 7, 0.1).stream().map(Map.Entry::getKey).toList();
        thoughts.findByOwnerIdAndIdIn(ownerId, focusIds).forEach(t -> p.append("- ").append(t.getTitle()).append('\n'));
        p.append("\nNew dreams (ideas the brain generated overnight):\n");
        insights.findByOwnerIdOrderByCreatedAtDesc(ownerId).stream()
                .filter(i -> i.getStatus() == Insight.Status.NEW).limit(3)
                .forEach(i -> thoughts.findById(i.getThoughtId()).ifPresent(t -> p.append("- ").append(t.getTitle()).append('\n')));
        p.append("\nImportant memories they are starting to forget:\n");
        fading.forEach(t -> p.append("- ").append(t.getTitle()).append('\n'));
        try {
            Brief brief = llm.generate(s,
                    "You write a person's morning brief from their second brain, in second person. headline: one line, "
                            + "max 12 words, capturing today's mental centre of gravity. body: 2–4 short sentences that connect "
                            + "what they're focused on with one dream and one fading memory worth revisiting. Warm, sharp, no fluff.",
                    p.toString(), Brief.class);
            BrainSettings fresh = settings.get(ownerId);
            fresh.setBriefHeadline(brief.headline());
            fresh.setBriefBody(brief.body());
            fresh.setBriefAt(Instant.now());
            settings.save(fresh);
        } catch (Exception e) {
            log.warn("Morning brief failed: {}", e.toString());
        }
    }
}
