package com.dailytracker.brain;

import java.time.Instant;
import java.util.List;

/** Request and response shapes for the Second Brain API. */
public final class BrainDtos {

    private BrainDtos() {
    }

    public record Stats(long thoughts, long synapses, int regions, int hippocampus, long newDreams,
                        Instant lastSleepAt, boolean sleeping, boolean forming, int formingDone, int formingTotal,
                        boolean generationEnabled, String providerLabel) {
    }

    public record RegionDto(Long id, String label, String keywords, String color, int size, double x, double y, double z) {
    }

    public record NodeDto(Long id, BrainSourceType type, String title, Long regionId, double x, double y, double z,
                          double strength, double activation, boolean fading) {
    }

    public record LinkDto(Long id, Long a, Long b, double w, Synapse.Type t) {
    }

    public record FocusDto(Long id, String title, BrainSourceType type, double activation, Long regionId) {
    }

    public record ConsciousnessDto(String theme, boolean themeByModel, List<FocusDto> focus) {
    }

    public record Overview(Stats stats, List<RegionDto> regions, List<NodeDto> thoughts, List<LinkDto> synapses,
                           ConsciousnessDto consciousness) {
    }

    public record GraphNode(Long id, BrainSourceType type, String title, Long regionId, String color,
                            double strength, double activation, int hop, boolean bridge) {
    }

    public record GraphDto(String title, String color, List<GraphNode> nodes, List<LinkDto> links) {
    }

    public record NeighborDto(Long synapseId, Long id, String title, BrainSourceType type, String color,
                              double weight, Synapse.Type synapseType, String reason) {
    }

    public record InsightDto(Long id, Long thoughtId, String title, String idea, Insight.Status status,
                             String whyNonObvious, String firstStep, int score, double novelty, String generatedBy,
                             String actedAs, List<FocusDto> parents, Instant createdAt) {
    }

    public record ThoughtDetail(Long id, BrainSourceType type, String title, String text, String tags, String route,
                                Long sourceId, Long regionId, String regionLabel, String color, double strength,
                                double stability, double retrievability, int recallCount, Instant lastRecalledAt,
                                Instant createdAt, double activation, List<NeighborDto> neighbors, InsightDto insight) {
    }

    public record FadingDto(Long id, String title, BrainSourceType type, String color, double strength,
                            double retrievability, long daysSinceRecall) {
    }

    public record EventDto(Long id, BrainEvent.Type type, Long thoughtId, String message, Instant at) {
    }

    public record BriefDto(String headline, String body, Instant writtenAt, ConsciousnessDto consciousness,
                           List<InsightDto> dreams, List<FadingDto> fading) {
    }

    public record SettingsDto(BrainSettings.Provider provider, boolean hasPersonalKey, boolean serverKeyAvailable,
                              String claudeModel, String ollamaModel, List<String> ollamaModels, boolean ollamaReachable,
                              String avatarId, String voiceId, Double voiceSpeed, Double voiceVolume, Boolean voiceReplies) {
    }

    public record SettingsUpdate(BrainSettings.Provider provider, String claudeApiKey, Boolean clearApiKey,
                                 String ollamaModel, String avatarId, String voiceId, Double voiceSpeed,
                                 Double voiceVolume, Boolean voiceReplies) {
    }

    public record CaptureRequest(String title, String text) {
    }

    /** One item pulled out of a brain dump. kind: THOUGHT, TODO, NOTE, MEMORY or GOAL; dueInDays: -1 when none. */
    public record DumpItem(String kind, String title, String text, int dueInDays) {
    }

    public record DumpRequest(String transcript) {
    }

    /** A fact about the speaker themself, e.g. category FAMILY, "My sister Noor lives in Lisbon". */
    public record SelfFactItem(String category, String statement) {
    }

    /** Proposed items and self-facts for review; nothing is saved yet. */
    public record DumpPlan(List<DumpItem> items, List<SelfFactItem> selfFacts, boolean byModel) {
    }

    public record DumpCommit(List<DumpItem> items, List<SelfFactItem> selfFacts) {
    }

    public record DumpResult(int thoughts, int todos, int notes, int memories, int goals, int facts) {
    }

    /** Structured output the model returns when organizing a dump. */
    public record ModelDump(List<DumpItem> items, List<SelfFactItem> selfFacts) {
    }

    public record SelfFactDto(Long id, String category, String statement, String source, Instant updatedAt) {
    }

    public record LinkRequest(Long a, Long b) {
    }

    public record FeedbackRequest(String action) {
    }

    /** One earlier turn of the conversation, sent back for context. */
    public record Exchange(String question, String answer) {
    }

    public record AskRequest(String question, List<Exchange> history, String timezone) {
    }

    public record AskResponse(String answer, boolean byModel, List<FocusDto> sources) {
    }

    /** Structured output the model returns for an ask. */
    public record ModelAnswer(String answer, List<Long> citedThoughtIds) {
    }
}
