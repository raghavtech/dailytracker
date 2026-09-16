package com.dailytracker.brain;

import com.dailytracker.brain.BrainDtos.*;
import com.dailytracker.article.ArticleRepository;
import com.dailytracker.common.ResourceNotFoundException;
import com.dailytracker.contact.ContactRepository;
import com.dailytracker.goal.Goal;
import com.dailytracker.goal.GoalRepository;
import com.dailytracker.memory.MemoryItemRepository;
import com.dailytracker.note.Note;
import com.dailytracker.note.NoteRepository;
import com.dailytracker.todo.Todo;
import com.dailytracker.todo.TodoRepository;
import com.dailytracker.user.User;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** Assembles the brain views and applies user commands. Writes are funnelled through the brain thread. */
@Service
public class BrainService {

    private static final String HIPPOCAMPUS_COLOR = "#e6e9ff";
    private static final int OVERVIEW_LINKS = 2500;

    private final ThoughtRepository thoughts;
    private final SynapseRepository synapses;
    private final RegionRepository regions;
    private final InsightRepository insights;
    private final BrainEventRepository events;
    private final BrainSettingsStore settings;
    private final BrainIngestService ingest;
    private final BrainGraph graph;
    private final BrainIndex index;
    private final EmbeddingService embeddings;
    private final ActivationEngine activation;
    private final ConsciousnessService consciousness;
    private final SleepService sleep;
    private final DreamService dreams;
    private final LlmService llm;
    private final SelfService self;
    private final BrainLog brainLog;
    private final ConversationLearner learner;
    private final Executor chatExecutor;
    private final Executor brainExecutor;
    private final NoteRepository notes;
    private final MemoryItemRepository memories;
    private final ArticleRepository articles;
    private final GoalRepository goals;
    private final TodoRepository todos;
    private final ContactRepository contacts;

    public BrainService(ThoughtRepository thoughts, SynapseRepository synapses, RegionRepository regions,
                        InsightRepository insights, BrainEventRepository events, BrainSettingsStore settings,
                        BrainIngestService ingest, BrainGraph graph, BrainIndex index, EmbeddingService embeddings,
                        ActivationEngine activation, ConsciousnessService consciousness, SleepService sleep,
                        DreamService dreams, LlmService llm, SelfService self, BrainLog brainLog,
                        @Qualifier("brainExecutor") Executor brainExecutor, NoteRepository notes,
                        MemoryItemRepository memories, ArticleRepository articles, GoalRepository goals,
                        TodoRepository todos, ContactRepository contacts, ConversationLearner learner,
                        @Qualifier("chatExecutor") Executor chatExecutor) {
        this.thoughts = thoughts;
        this.synapses = synapses;
        this.regions = regions;
        this.insights = insights;
        this.events = events;
        this.settings = settings;
        this.ingest = ingest;
        this.graph = graph;
        this.index = index;
        this.embeddings = embeddings;
        this.activation = activation;
        this.consciousness = consciousness;
        this.sleep = sleep;
        this.dreams = dreams;
        this.llm = llm;
        this.self = self;
        this.brainLog = brainLog;
        this.brainExecutor = brainExecutor;
        this.notes = notes;
        this.memories = memories;
        this.articles = articles;
        this.goals = goals;
        this.todos = todos;
        this.contacts = contacts;
        this.learner = learner;
        this.chatExecutor = chatExecutor;
    }

    // ----- Views -----

    public Overview overview(User me) {
        Long uid = me.getId();
        List<ThoughtRepository.NodeRow> all = thoughts.nodeRows(uid);
        if (all.isEmpty() && hasSources(me)) ingest.startBackfill(uid);

        Instant now = Instant.now();
        Map<Long, Double> act = activation.snapshot(uid);
        List<Region> regionList = regions.findByOwnerIdOrderBySizeDesc(uid);
        List<RegionDto> regionDtos = regionList.stream().map(r -> {
            double[] a = BrainLayout.SLOTS[r.getSlot()];
            return new RegionDto(r.getId(), r.getLabel(), r.getKeywords(), r.getColor(), r.getSize(), a[0], a[1], a[2]);
        }).toList();
        List<NodeDto> nodes = all.stream().map(t -> new NodeDto(t.id(), t.sourceType(), t.title(), t.regionId(),
                round(t.x()), round(t.y()), round(t.z()), round(t.strength()), round(act.getOrDefault(t.id(), 0.0)),
                t.sourceType() != BrainSourceType.INSIGHT && t.strength() >= 0.4 && t.retrievability(now) < 0.3)).toList();
        List<LinkDto> links = synapses.findByOwnerId(uid).stream()
                .sorted(Comparator.comparingDouble(Synapse::getWeight).reversed())
                .limit(OVERVIEW_LINKS).map(BrainService::link).toList();
        return new Overview(stats(me, all), regionDtos, nodes, links, consciousness(uid));
    }

    private Stats stats(User me, List<ThoughtRepository.NodeRow> all) {
        Long uid = me.getId();
        BrainSettings s = settings.get(uid);
        BrainIngestService.Forming f = ingest.forming(uid);
        return new Stats(all.size(), synapses.countByOwnerId(uid), regions.findByOwnerIdOrderBySizeDesc(uid).size(),
                (int) all.stream().filter(t -> t.regionId() == null).count(),
                insights.countByOwnerIdAndStatus(uid, Insight.Status.NEW), s.getLastSleepAt(), sleep.isSleeping(uid),
                f != null, f == null ? 0 : f.done(), f == null ? 0 : f.total(), llm.enabled(s), llm.describe(s));
    }

    public ConsciousnessDto consciousness(Long uid) {
        ConsciousnessService.State st = consciousness.current(uid);
        return new ConsciousnessDto(st.theme(), st.themeByModel(), st.focus().stream()
                .map(f -> focus(f.thought(), f.activation())).toList());
    }

    public GraphDto regionGraph(User me, Long regionId) {
        Long uid = me.getId();
        Region region = regions.findById(regionId).filter(r -> r.getOwnerId().equals(uid))
                .orElseThrow(() -> new ResourceNotFoundException("Region", regionId));
        List<Thought> members = thoughts.findByOwnerIdAndRegionId(uid, regionId);
        Set<Long> memberIds = members.stream().map(Thought::getId).collect(Collectors.toSet());
        List<Synapse> touching = memberIds.isEmpty() ? List.of() : synapses.touchingAny(memberIds);

        // Strongest links leaving the region become "bridge" nodes toward other regions.
        List<Synapse> outward = touching.stream()
                .filter(s -> !(memberIds.contains(s.getFromId()) && memberIds.contains(s.getToId())))
                .sorted(Comparator.comparingDouble(Synapse::getWeight).reversed()).toList();
        Set<Long> bridgeIds = new LinkedHashSet<>();
        for (Synapse s : outward) {
            if (bridgeIds.size() >= 24) break;
            bridgeIds.add(memberIds.contains(s.getFromId()) ? s.getToId() : s.getFromId());
        }
        List<Thought> nodes = new ArrayList<>(members);
        nodes.addAll(thoughts.findByOwnerIdAndIdIn(uid, bridgeIds));
        Set<Long> included = nodes.stream().map(Thought::getId).collect(Collectors.toSet());
        Map<Long, Double> act = activation.snapshot(uid);
        Map<Long, String> colors = regionColors(uid);
        List<GraphNode> graphNodes = nodes.stream().map(t -> new GraphNode(t.getId(), t.getSourceType(), t.getTitle(),
                t.getRegionId(), color(colors, t), t.getStrength(), act.getOrDefault(t.getId(), 0.0),
                memberIds.contains(t.getId()) ? 0 : 1, !memberIds.contains(t.getId()))).toList();
        List<LinkDto> links = touching.stream()
                .filter(s -> included.contains(s.getFromId()) && included.contains(s.getToId()))
                .map(BrainService::link).toList();
        return new GraphDto(region.getLabel(), region.getColor(), graphNodes, links);
    }

    public GraphDto thoughtGraph(User me, Long id) {
        Long uid = me.getId();
        Thought center = owned(me, id);
        Map<Long, Integer> hop = new LinkedHashMap<>();
        hop.put(id, 0);
        List<Synapse> first = synapses.touching(id).stream()
                .sorted(Comparator.comparingDouble(Synapse::getWeight).reversed()).limit(16).toList();
        first.forEach(s -> hop.putIfAbsent(s.other(id), 1));
        List<Long> ring1 = first.stream().map(s -> s.other(id)).toList();
        if (!ring1.isEmpty()) {
            Map<Long, List<Synapse>> byNode = new HashMap<>();
            for (Synapse s : synapses.touchingAny(ring1)) {
                if (ring1.contains(s.getFromId())) byNode.computeIfAbsent(s.getFromId(), k -> new ArrayList<>()).add(s);
                if (ring1.contains(s.getToId())) byNode.computeIfAbsent(s.getToId(), k -> new ArrayList<>()).add(s);
            }
            for (Long n : ring1) {
                byNode.getOrDefault(n, List.of()).stream()
                        .sorted(Comparator.comparingDouble(Synapse::getWeight).reversed())
                        .map(s -> s.other(n)).filter(o -> !hop.containsKey(o)).limit(3)
                        .forEach(o -> {
                            if (hop.size() < 56) hop.putIfAbsent(o, 2);
                        });
            }
        }
        Map<Long, Thought> byId = thoughts.findByOwnerIdAndIdIn(uid, hop.keySet()).stream()
                .collect(Collectors.toMap(Thought::getId, Function.identity()));
        Map<Long, Double> act = activation.snapshot(uid);
        Map<Long, String> colors = regionColors(uid);
        List<GraphNode> nodes = hop.entrySet().stream().filter(e -> byId.containsKey(e.getKey())).map(e -> {
            Thought t = byId.get(e.getKey());
            return new GraphNode(t.getId(), t.getSourceType(), t.getTitle(), t.getRegionId(), color(colors, t),
                    t.getStrength(), act.getOrDefault(t.getId(), 0.0), e.getValue(), false);
        }).toList();
        List<LinkDto> links = synapses.touchingAny(byId.keySet()).stream()
                .filter(s -> byId.containsKey(s.getFromId()) && byId.containsKey(s.getToId()))
                .map(BrainService::link).toList();
        return new GraphDto(center.getTitle(), color(colors, center), nodes, links);
    }

    public ThoughtDetail detail(User me, Long id) {
        Long uid = me.getId();
        Thought t = owned(me, id);
        Map<Long, String> colors = regionColors(uid);
        List<Synapse> links = synapses.touching(id).stream()
                .sorted(Comparator.comparingDouble(Synapse::getWeight).reversed()).toList();
        Map<Long, Thought> neighbors = thoughts.findByOwnerIdAndIdIn(uid, links.stream().map(s -> s.other(id)).toList())
                .stream().collect(Collectors.toMap(Thought::getId, Function.identity()));
        List<NeighborDto> neighborDtos = links.stream().filter(s -> neighbors.containsKey(s.other(id))).map(s -> {
            Thought n = neighbors.get(s.other(id));
            return new NeighborDto(s.getId(), n.getId(), n.getTitle(), n.getSourceType(), color(colors, n),
                    round(s.getWeight()), s.getType(), s.getReason());
        }).toList();
        Region region = t.getRegionId() == null ? null : regions.findById(t.getRegionId()).orElse(null);
        InsightDto insight = t.getSourceType() == BrainSourceType.INSIGHT
                ? insights.findFirstByThoughtId(id).map(i -> insight(i, t)).orElse(null) : null;
        return new ThoughtDetail(t.getId(), t.getSourceType(), t.getTitle(), t.getText(), t.getTags(),
                t.getSourceType().getRoute(), t.getSourceId(), t.getRegionId(),
                region == null ? "Hippocampus (not yet consolidated)" : region.getLabel(), color(colors, t),
                round(t.getStrength()), round(t.getStability()), round(t.retrievability(Instant.now())), t.getRecallCount(),
                t.getLastRecalledAt(), t.getCreatedAt(), round(activation.of(uid, id)), neighborDtos, insight);
    }

    public List<FadingDto> fading(User me) {
        Instant now = Instant.now();
        Map<Long, String> colors = regionColors(me.getId());
        return thoughts.findByOwnerId(me.getId()).stream().filter(t -> isFading(t, now))
                .sorted(Comparator.comparingDouble(Thought::getStrength).reversed()).limit(12)
                .map(t -> new FadingDto(t.getId(), t.getTitle(), t.getSourceType(), color(colors, t), round(t.getStrength()),
                        round(t.retrievability(now)), Duration.between(lastTouch(t), now).toDays()))
                .toList();
    }

    public List<InsightDto> insightList(User me) {
        List<Insight> list = insights.findByOwnerIdOrderByCreatedAtDesc(me.getId()).stream()
                .filter(i -> i.getStatus() != Insight.Status.DISMISSED).limit(40).toList();
        Map<Long, Thought> byId = thoughts.findByOwnerIdAndIdIn(me.getId(), list.stream().map(Insight::getThoughtId).toList())
                .stream().collect(Collectors.toMap(Thought::getId, Function.identity()));
        return list.stream().filter(i -> byId.containsKey(i.getThoughtId()))
                .map(i -> insight(i, byId.get(i.getThoughtId()))).toList();
    }

    public List<EventDto> events(User me, Long afterId) {
        List<BrainEvent> list = afterId == null
                ? events.findTop40ByOwnerIdOrderByIdDesc(me.getId())
                : events.findTop40ByOwnerIdAndIdGreaterThanOrderByIdDesc(me.getId(), afterId);
        return list.stream().map(e -> new EventDto(e.getId(), e.getType(), e.getThoughtId(), e.getMessage(), e.getCreatedAt())).toList();
    }

    public BriefDto brief(User me) {
        BrainSettings s = settings.get(me.getId());
        List<InsightDto> fresh = insightList(me).stream().filter(i -> i.status() == Insight.Status.NEW).limit(3).toList();
        return new BriefDto(s.getBriefHeadline(), s.getBriefBody(), s.getBriefAt(), consciousness(me.getId()), fresh,
                fading(me).stream().limit(3).toList());
    }

    public List<FocusDto> search(User me, String q) {
        if (q == null || q.isBlank()) return List.of();
        return thoughts.searchTitle(me.getId(), q.trim()).stream().limit(15).map(t -> focus(t, 0)).toList();
    }

    // ----- Commands -----

    public void activate(User me, Long id) {
        owned(me, id);
        activation.activate(me.getId(), id, 1.0, ActivationEngine.Cause.USER);
    }

    public CompletableFuture<ThoughtDetail> capture(User me, CaptureRequest req) {
        if (req == null || req.title() == null || req.title().isBlank()) throw new IllegalArgumentException("A thought needs a title");
        return CompletableFuture.supplyAsync(() -> ingest.capture(me.getId(), req.title().trim(), req.text()), brainExecutor)
                .thenApply(t -> detail(me, t.getId()));
    }

    public CompletableFuture<Void> forget(User me, Long id) {
        Thought t = owned(me, id);
        if (t.getSourceType() != BrainSourceType.RAW && t.getSourceType() != BrainSourceType.INSIGHT) {
            throw new IllegalArgumentException("This thought mirrors an item in " + t.getSourceType().getRoute()
                    + " — delete it there to forget it");
        }
        return CompletableFuture.runAsync(() -> ingest.forget(t), brainExecutor);
    }

    public CompletableFuture<LinkDto> link(User me, LinkRequest req) {
        Thought a = owned(me, req.a());
        Thought b = owned(me, req.b());
        if (a.getId().equals(b.getId())) throw new IllegalArgumentException("A thought can't link to itself");
        return CompletableFuture.supplyAsync(() -> {
            Synapse s = graph.link(me.getId(), a.getId(), b.getId(), Synapse.Type.EXPLICIT, 0.9, "Linked by you");
            brainLog.log(me.getId(), BrainEvent.Type.LINKED, a.getId(), "Linked " + BrainLog.quote(a.getTitle()) + " ↔ " + BrainLog.quote(b.getTitle()));
            return link(s);
        }, brainExecutor);
    }

    public CompletableFuture<Void> unlink(User me, Long synapseId) {
        Synapse s = synapses.findById(synapseId).filter(x -> x.getOwnerId().equals(me.getId()))
                .orElseThrow(() -> new ResourceNotFoundException("Synapse", synapseId));
        return CompletableFuture.runAsync(() -> synapses.delete(s), brainExecutor);
    }

    public CompletableFuture<ThoughtDetail> dreamFrom(User me, Long thoughtId) {
        owned(me, thoughtId);
        BrainSettings s = settings.get(me.getId());
        if (!llm.enabled(s)) throw new LlmService.LlmException("Turn on Claude or Ollama in brain settings to dream", null);
        return CompletableFuture.supplyAsync(() -> dreams.dreamFrom(me.getId(), thoughtId), brainExecutor)
                .thenApply(t -> {
                    if (t == null) throw new LlmService.LlmException("Nothing worthwhile came from this thought — try another", null);
                    return detail(me, t.getId());
                });
    }

    public boolean sleepNow(User me) {
        return sleep.requestSleep(me.getId());
    }

    public CompletableFuture<InsightDto> feedback(User me, Long insightId, String action) {
        Insight insight = insights.findById(insightId).filter(i -> i.getOwnerId().equals(me.getId()))
                .orElseThrow(() -> new ResourceNotFoundException("Insight", insightId));
        Thought t = thoughts.findById(insight.getThoughtId()).orElseThrow(() -> new ResourceNotFoundException("Thought", insight.getThoughtId()));
        String a = action == null ? "" : action.trim().toUpperCase(Locale.ROOT);
        String body = t.getText() + (insight.getFirstStep() == null ? "" : "\n\nFirst step: " + insight.getFirstStep());
        BrainSourceType createdType = null;
        Long createdId = null;
        switch (a) {
            case "KEEP", "DISMISS" -> { }
            case "TODO" -> {
                Todo todo = new Todo();
                todo.setOwner(me);
                todo.setTitle(insight.getFirstStep() != null && !insight.getFirstStep().isBlank()
                        ? BrainIngestService.truncate(insight.getFirstStep(), 250) : t.getTitle());
                todo.setDescription(BrainIngestService.truncate("From a dream: " + t.getTitle() + "\n\n" + t.getText(), 4000));
                todo.setTargetDate(LocalDate.now().plusDays(7));
                createdId = todos.save(todo).getId();
                createdType = BrainSourceType.TODO;
            }
            case "GOAL" -> {
                Goal goal = new Goal();
                goal.setOwner(me);
                goal.setTitle(BrainIngestService.truncate(t.getTitle(), 250));
                goal.setDescription(BrainIngestService.truncate(body, 4000));
                goal.setCategory("From my brain");
                createdId = goals.save(goal).getId();
                createdType = BrainSourceType.GOAL;
            }
            case "NOTE" -> {
                Note note = new Note();
                note.setOwner(me);
                note.setTitle(BrainIngestService.truncate(t.getTitle(), 250));
                note.setContent(BrainIngestService.truncate(body + "\n\nWhy it's non-obvious: " + insight.getWhyNonObvious(), 16000));
                note.setTags("insight");
                createdId = notes.save(note).getId();
                createdType = BrainSourceType.NOTE;
            }
            default -> throw new IllegalArgumentException("Unknown action: " + action);
        }
        BrainSourceType madeType = createdType;
        Long madeId = createdId;
        return CompletableFuture.supplyAsync(() -> {
            Instant now = Instant.now();
            // The new item was ingested just ahead of this task (its save event queued first); tie it to the dream.
            if (madeType != null) {
                thoughts.findFirstByOwnerIdAndSourceTypeAndSourceId(me.getId(), madeType, madeId).ifPresent(made ->
                        graph.link(me.getId(), t.getId(), made.getId(), Synapse.Type.DERIVED, 0.95,
                                "Became a " + madeType.name().toLowerCase(Locale.ROOT)));
            }
            switch (a) {
                case "DISMISS" -> {
                    insight.setStatus(Insight.Status.DISMISSED);
                    insights.save(insight);
                    ingest.forget(t);
                    return null;
                }
                case "KEEP" -> insight.setStatus(Insight.Status.KEPT);
                default -> {
                    insight.setStatus(Insight.Status.ACTED);
                    insight.setActedAs(a);
                }
            }
            insights.save(insight);
            // Acting on an idea strengthens it and the memories it came from.
            t.setStrength(Math.min(1, t.getStrength() + 0.25));
            t.setLastRecalledAt(now);
            thoughts.save(t);
            for (Thought p : thoughts.findByOwnerIdAndIdIn(me.getId(), insight.parents())) {
                p.setStrength(Math.min(1, p.getStrength() + 0.08));
                thoughts.save(p);
            }
            activation.activate(me.getId(), t.getId(), 1.0, ActivationEngine.Cause.USER);
            return insight(insight, t);
        }, brainExecutor);
    }

    private static final String CONVERSE = """
            You are the person's second brain — their own memories, notes, plans and people — talking with them. \
            Your reply may be read aloud, so answer the way you would speak: 1–4 short sentences, warm and direct, \
            no markdown, lists or emojis.
            Ground everything in what you are given: the date and time, what they have told you about themselves, their \
            due to-dos and goals, the thoughts retrieved below, and the conversation so far. If you don't know something \
            about them, say so briefly and invite them to tell you in a brain dump. Never invent facts about their life.
            Don't mention thought ids.""";
    private static final String CITE = "\ncitedThoughtIds: ids of the retrieved thoughts you actually used (empty if none).";
    private static final Pattern ASKS_TIME = Pattern.compile(
            "\\b(what(?:'s| is)? (?:the )?(?:date|day|time)|what day is (?:it|today)|today's date|what time is it)\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern ASKS_SELF = Pattern.compile(
            "\\b(who am i|what(?:'s| is) my name|what do you know about me|tell me about (?:me|myself))\\b", Pattern.CASE_INSENSITIVE);

    /** Retrieval and grounding shared by both ask flavours. */
    private record Grounding(List<Thought> ranked, String prompt, BrainSettings settings) {
    }

    private Grounding ground(User me, AskRequest req) {
        String question = req == null ? null : req.question();
        if (question == null || question.isBlank()) throw new IllegalArgumentException("Ask something");
        Long uid = me.getId();
        List<BrainIndex.Hit> hits = index.nearest(uid, embeddings.embed(question), 8, 0.25, null);
        Map<Long, Thought> byId = thoughts.findByOwnerIdAndIdIn(uid, hits.stream().map(BrainIndex.Hit::id).toList())
                .stream().collect(Collectors.toMap(Thought::getId, Function.identity()));
        List<Thought> ranked = hits.stream().map(h -> byId.get(h.id())).filter(Objects::nonNull).toList();
        ranked.stream().limit(3).forEach(t -> activation.activate(uid, t.getId(), 0.8, ActivationEngine.Cause.USER));

        BrainSettings s = settings.get(uid);
        if (!llm.enabled(s)) return new Grounding(ranked, null, s);
        StringBuilder p = new StringBuilder(self.context(me, req.timezone()));
        List<Exchange> history = req.history() == null ? List.of() : req.history();
        if (!history.isEmpty()) {
            p.append("\nConversation so far:\n");
            history.stream().skip(Math.max(0, history.size() - 4)).forEach(e ->
                    p.append("They: ").append(e.question()).append("\nYou: ").append(e.answer()).append('\n'));
        }
        p.append("\nThoughts retrieved for this question:\n");
        if (ranked.isEmpty()) p.append("(none)\n");
        for (Thought t : ranked) {
            String text = t.getText() == null ? "" : t.getText();
            if (text.length() > 1200) text = text.substring(0, 1200) + "…";
            p.append("[id ").append(t.getId()).append("] (").append(t.getSourceType().name().toLowerCase(Locale.ROOT))
                    .append(") ").append(t.getTitle()).append('\n').append(text).append("\n\n");
        }
        p.append("\nThey ask: ").append(question.trim());
        return new Grounding(ranked, p.toString(), s);
    }

    public AskResponse ask(User me, AskRequest req) {
        Grounding g = ground(me, req);
        if (g.prompt() == null) {
            return new AskResponse(answerWithoutModel(me, req.question(), req.timezone(), g.ranked()), false,
                    g.ranked().stream().map(t -> focus(t, 0)).toList());
        }
        ModelAnswer answer = llm.generate(g.settings(), CONVERSE + CITE, g.prompt(), ModelAnswer.class);
        Set<Long> cited = new HashSet<>(answer.citedThoughtIds() == null ? List.of() : answer.citedThoughtIds());
        List<FocusDto> sources = g.ranked().stream()
                .filter(t -> cited.contains(t.getId()) || cited.isEmpty())
                .sorted(Comparator.comparing((Thought t) -> !cited.contains(t.getId())))
                .map(t -> focus(t, cited.contains(t.getId()) ? 1 : 0)).toList();
        chatExecutor.execute(() -> learner.learn(me, req.question(), answer.answer()));
        return new AskResponse(answer.answer(), true, sources);
    }

    /** Receives a streamed answer: the closest thoughts first, then text as it is generated. */
    public interface AnswerSink {
        void sources(List<FocusDto> sources);

        void delta(String text);

        void done(String answer, boolean byModel);

        /** What the exchange taught the brain — sent after the answer, so the sky can grow. */
        default void learned(ConversationLearner.Learned learned) {
        }
    }

    /** Like {@link #ask} but streams the answer, so speech can begin with the first sentence. */
    public void askStream(User me, AskRequest req, AnswerSink sink) {
        Grounding g = ground(me, req);
        sink.sources(g.ranked().stream().limit(4).map(t -> focus(t, 0)).toList());
        if (g.prompt() == null) {
            String answer = answerWithoutModel(me, req.question(), req.timezone(), g.ranked());
            sink.delta(answer);
            sink.done(answer, false);
            return;
        }
        String answer = llm.stream(g.settings(), CONVERSE, g.prompt(), sink::delta);
        String full = answer.trim();
        sink.done(full, true);
        ConversationLearner.Learned learned = learner.learn(me, req.question(), full);
        if (!learned.isEmpty()) sink.learned(learned);
    }

    /** Spoken-style answers for the basics when no model is enabled. */
    private String answerWithoutModel(User me, String question, String timezone, List<Thought> ranked) {
        if (ASKS_TIME.matcher(question).find()) {
            return "It's " + self.now(timezone).format(DateTimeFormatter.ofPattern("EEEE, MMMM d, yyyy, 'and the time is' h:mm a", Locale.ENGLISH)) + ".";
        }
        if (ASKS_SELF.matcher(question).find()) {
            List<String> known = self.list(me.getId()).stream().map(SelfFact::getStatement).limit(4).toList();
            String intro = "You're " + me.getDisplayNameOrUsername() + ".";
            return known.isEmpty()
                    ? intro + " Tell me more about yourself in a brain dump and I'll remember it."
                    : intro + " You've told me: " + String.join(". ", known) + ".";
        }
        if (ranked.isEmpty()) return "I don't have anything on that yet. Tell me about it in a brain dump.";
        List<String> titles = ranked.stream().limit(3).map(Thought::getTitle).toList();
        return "The closest things in your brain are " + (titles.size() == 1 ? titles.get(0)
                : String.join(", ", titles.subList(0, titles.size() - 1)) + " and " + titles.get(titles.size() - 1)) + ".";
    }

    public SettingsDto settingsDto(User me) {
        BrainSettings s = settings.get(me.getId());
        List<String> models = llm.ollamaModels();
        return new SettingsDto(s.getProvider(), s.getClaudeApiKey() != null && !s.getClaudeApiKey().isBlank(),
                llm.serverKeyAvailable(), llm.claudeModel(), llm.ollamaModel(s), models == null ? List.of() : models, models != null,
                s.getAvatarId(), s.getVoiceId(), s.getVoiceSpeed(), s.getVoiceVolume(), s.getVoiceReplies());
    }

    public SettingsDto updateSettings(User me, SettingsUpdate req) {
        BrainSettings s = settings.get(me.getId());
        if (req.provider() != null) s.setProvider(req.provider());
        if (Boolean.TRUE.equals(req.clearApiKey())) s.setClaudeApiKey(null);
        else if (req.claudeApiKey() != null && !req.claudeApiKey().isBlank()) s.setClaudeApiKey(req.claudeApiKey().trim());
        if (req.ollamaModel() != null && !req.ollamaModel().isBlank()) s.setOllamaModel(req.ollamaModel().trim());
        // How the brain speaks follows the person to whichever device they sign in on.
        if (req.avatarId() != null && !req.avatarId().isBlank()) s.setAvatarId(req.avatarId().trim());
        if (req.voiceId() != null && !req.voiceId().isBlank()) s.setVoiceId(req.voiceId().trim());
        if (req.voiceSpeed() != null) s.setVoiceSpeed(clamp(req.voiceSpeed(), 0.5, 2.0));
        if (req.voiceVolume() != null) s.setVoiceVolume(clamp(req.voiceVolume(), 0.2, 3.0));
        if (req.voiceReplies() != null) s.setVoiceReplies(req.voiceReplies());
        if (s.getProvider() == BrainSettings.Provider.CLAUDE && !llm.enabled(s)) {
            throw new IllegalArgumentException("Claude needs an API key: add yours, or set ANTHROPIC_API_KEY on the server");
        }
        // A new voice should re-narrate.
        s.setThemeFocusKey(null);
        s.setThemeAt(null);
        settings.save(s);
        return settingsDto(me);
    }

    // ----- Helpers -----

    private Thought owned(User me, Long id) {
        if (id == null) throw new IllegalArgumentException("Missing thought id");
        return thoughts.findById(id).filter(t -> t.getOwner() != null && t.getOwner().getId().equals(me.getId()))
                .orElseThrow(() -> new ResourceNotFoundException("Thought", id));
    }

    private boolean hasSources(User me) {
        return !notes.findByOwnerOrderByUpdatedAtDesc(me).isEmpty()
                || !memories.findByOwnerOrderByPinnedDescUpdatedAtDesc(me).isEmpty()
                || !articles.findByOwnerOrderByReadDateDescCreatedAtDesc(me).isEmpty()
                || !goals.findByOwnerOrderByTargetDateAscCreatedAtDesc(me).isEmpty()
                || !todos.findByOwnerOrderByTargetDateAscCreatedAtDesc(me).isEmpty()
                || !contacts.findByOwnerOrderByNameAsc(me).isEmpty();
    }

    private InsightDto insight(Insight i, Thought t) {
        List<FocusDto> parents = thoughts.findByOwnerIdAndIdIn(i.getOwnerId(), i.parents()).stream().map(p -> focus(p, 0)).toList();
        return new InsightDto(i.getId(), t.getId(), t.getTitle(), t.getText(), i.getStatus(), i.getWhyNonObvious(),
                i.getFirstStep(), i.getScore(), i.getNovelty(), i.getGeneratedBy(), i.getActedAs(), parents, i.getCreatedAt());
    }

    private Map<Long, String> regionColors(Long uid) {
        return regions.findByOwnerIdOrderBySizeDesc(uid).stream().collect(Collectors.toMap(Region::getId, Region::getColor));
    }

    private static String color(Map<Long, String> colors, Thought t) {
        return t.getRegionId() == null ? HIPPOCAMPUS_COLOR : colors.getOrDefault(t.getRegionId(), HIPPOCAMPUS_COLOR);
    }

    private static double clamp(double v, double min, double max) {
        return Math.max(min, Math.min(max, v));
    }

    private static FocusDto focus(Thought t, double activation) {
        return new FocusDto(t.getId(), t.getTitle(), t.getSourceType(), round(activation), t.getRegionId());
    }

    private static LinkDto link(Synapse s) {
        return new LinkDto(s.getId(), s.getFromId(), s.getToId(), round(s.getWeight()), s.getType());
    }

    private static boolean isFading(Thought t, Instant now) {
        return t.getSourceType() != BrainSourceType.INSIGHT && t.getStrength() >= 0.4 && t.retrievability(now) < 0.3;
    }

    private static Instant lastTouch(Thought t) {
        return t.getLastRecalledAt() != null ? t.getLastRecalledAt() : t.getCreatedAt();
    }

    private static double round(double v) {
        return Math.round(v * 1000) / 1000.0;
    }
}
