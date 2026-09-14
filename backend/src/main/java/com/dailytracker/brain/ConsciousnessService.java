package com.dailytracker.brain;

import com.dailytracker.goal.Goal;
import com.dailytracker.goal.GoalRepository;
import com.dailytracker.memory.MemoryItemRepository;
import com.dailytracker.todo.Todo;
import com.dailytracker.todo.TodoRepository;
import com.dailytracker.user.User;
import com.dailytracker.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Working memory plus a one-sentence theme describing what the mind is circling right now. */
@Service
public class ConsciousnessService {

    private static final Logger log = LoggerFactory.getLogger(ConsciousnessService.class);
    private static final int WORKING_MEMORY = 7;

    public record Focus(Thought thought, double activation) {
    }

    public record State(String theme, boolean themeByModel, List<Focus> focus) {
    }

    public record Theme(String sentence) {
    }

    private final ActivationEngine activation;
    private final ThoughtRepository thoughts;
    private final RegionRepository regions;
    private final BrainSettingsStore settings;
    private final LlmService llm;
    private final TodoRepository todos;
    private final GoalRepository goals;
    private final MemoryItemRepository memories;
    private final UserRepository users;
    private final Executor brainExecutor;
    private final Set<Long> themeInFlight = ConcurrentHashMap.newKeySet();

    public ConsciousnessService(ActivationEngine activation, ThoughtRepository thoughts, RegionRepository regions,
                                BrainSettingsStore settings, LlmService llm, TodoRepository todos, GoalRepository goals,
                                MemoryItemRepository memories, UserRepository users,
                                @Qualifier("brainExecutor") Executor brainExecutor) {
        this.activation = activation;
        this.thoughts = thoughts;
        this.regions = regions;
        this.settings = settings;
        this.llm = llm;
        this.todos = todos;
        this.goals = goals;
        this.memories = memories;
        this.users = users;
        this.brainExecutor = brainExecutor;
    }

    public State current(Long ownerId) {
        injectAmbientContext(ownerId);
        List<Map.Entry<Long, Double>> top = activation.top(ownerId, WORKING_MEMORY, 0.12);
        Map<Long, Thought> byId = thoughts.findByOwnerIdAndIdIn(ownerId, top.stream().map(Map.Entry::getKey).toList())
                .stream().collect(Collectors.toMap(Thought::getId, Function.identity()));
        List<Focus> focus = top.stream().filter(e -> byId.containsKey(e.getKey()))
                .map(e -> new Focus(byId.get(e.getKey()), e.getValue())).toList();
        if (focus.isEmpty()) return new State(null, false, focus);

        BrainSettings s = settings.get(ownerId);
        String key = focus.stream().limit(3).map(f -> f.thought().getId()).sorted().map(String::valueOf).collect(Collectors.joining(","));
        boolean fresh = key.equals(s.getThemeFocusKey()) && s.getTheme() != null;
        if (!fresh && llm.enabled(s)
                && (s.getThemeAt() == null || Duration.between(s.getThemeAt(), Instant.now()).toMinutes() >= 10)
                && themeInFlight.add(ownerId)) {
            List<String> titles = focus.stream().map(f -> f.thought().getTitle()).toList();
            brainExecutor.execute(() -> writeTheme(ownerId, key, titles));
        }
        if (fresh || (s.getTheme() != null && llm.enabled(s))) return new State(s.getTheme(), true, focus);
        return new State(heuristicTheme(ownerId, focus), false, focus);
    }

    private void writeTheme(Long ownerId, String key, List<String> titles) {
        try {
            BrainSettings s = settings.get(ownerId);
            Theme theme = llm.generate(s,
                    "You narrate a person's stream of consciousness from the thoughts currently active in their second "
                            + "brain (most active first). Write ONE sentence, second person, max 22 words, naming the "
                            + "underlying thread that connects them — not a list.",
                    String.join("\n", titles), Theme.class);
            s = settings.get(ownerId);
            s.setTheme(theme.sentence());
            s.setThemeFocusKey(key);
            s.setThemeAt(Instant.now());
            settings.save(s);
        } catch (Exception e) {
            log.warn("Theme generation failed: {}", e.toString());
            BrainSettings s = settings.get(ownerId);
            s.setThemeAt(Instant.now());
            settings.save(s);
        } finally {
            themeInFlight.remove(ownerId);
        }
    }

    private String heuristicTheme(Long ownerId, List<Focus> focus) {
        Map<Long, String> labels = regions.findByOwnerIdOrderBySizeDesc(ownerId).stream()
                .collect(Collectors.toMap(Region::getId, r -> r.getLabel() == null ? "" : r.getLabel()));
        List<String> top = focus.stream().map(f -> labels.get(f.thought().getRegionId())).filter(Objects::nonNull)
                .collect(Collectors.groupingBy(l -> l, LinkedHashMap::new, Collectors.counting()))
                .entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                .map(Map.Entry::getKey).limit(2).toList();
        if (top.size() == 2) return "Your mind is circling " + top.get(0) + " and " + top.get(1) + ".";
        if (top.size() == 1) return "Your mind is on " + top.get(0) + ".";
        return "Fresh on your mind: " + BrainLog.quote(focus.get(0).thought().getTitle())
                + (focus.size() > 1 ? " and " + BrainLog.quote(focus.get(1).thought().getTitle()) : "") + ".";
    }

    /** Once a day, today's context (due todos, active goals, pinned memories) enters consciousness on its own. */
    private void injectAmbientContext(Long ownerId) {
        BrainSettings s = settings.get(ownerId);
        String today = LocalDate.now().toString();
        if (today.equals(s.getAmbientDay())) return;
        s.setAmbientDay(today);
        settings.save(s);
        User owner = users.getReferenceById(ownerId);
        LocalDate soon = LocalDate.now().plusDays(3);
        todos.findByOwnerOrderByTargetDateAscCreatedAtDesc(owner).stream()
                .filter(t -> t.getStatus() != Todo.Status.DONE && t.getTargetDate() != null && !t.getTargetDate().isAfter(soon))
                .limit(4).forEach(t -> ambient(ownerId, BrainSourceType.TODO, t.getId(), 0.55));
        goals.findByOwnerAndStatusOrderByTargetDateAsc(owner, Goal.Status.ACTIVE).stream().limit(3)
                .forEach(g -> ambient(ownerId, BrainSourceType.GOAL, g.getId(), 0.4));
        memories.findByOwnerOrderByPinnedDescUpdatedAtDesc(owner).stream().filter(m -> m.isPinned()).limit(2)
                .forEach(m -> ambient(ownerId, BrainSourceType.MEMORY, m.getId(), 0.35));
    }

    private void ambient(Long ownerId, BrainSourceType type, Long sourceId, double strength) {
        thoughts.findFirstByOwnerIdAndSourceTypeAndSourceId(ownerId, type, sourceId)
                .ifPresent(t -> activation.activate(ownerId, t.getId(), strength, ActivationEngine.Cause.AMBIENT));
    }
}
