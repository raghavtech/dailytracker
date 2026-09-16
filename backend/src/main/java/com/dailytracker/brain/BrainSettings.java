package com.dailytracker.brain;

import com.dailytracker.common.BaseEntity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;

import java.time.Instant;

/** Per-user brain configuration and slow-changing state (one row per user). */
@Entity
@Table(name = "brain_settings")
public class BrainSettings extends BaseEntity {

    /** Which model dreams, names regions and narrates. NONE keeps everything on-device and skips generation. */
    public enum Provider { NONE, CLAUDE, OLLAMA }

    @Column(nullable = false, unique = true)
    private Long ownerId;

    @Enumerated(EnumType.STRING)
    private Provider provider = Provider.NONE;

    /** Optional personal Anthropic key; falls back to the server's ANTHROPIC_API_KEY. Never serialized. */
    @JsonIgnore
    private String claudeApiKey;

    private String ollamaModel;

    /** How the brain speaks: which face, which voice, and how fast and loud. */
    private String avatarId;

    private String voiceId;

    private Double voiceSpeed;

    private Double voiceVolume;

    private Boolean voiceReplies;

    @Column(length = 1000)
    private String theme;

    /** Focus thought ids the theme was written for, so it is only regenerated when focus shifts. */
    @JsonIgnore
    private String themeFocusKey;

    private Instant themeAt;

    private Instant lastSleepAt;

    @Column(length = 4000)
    private String briefHeadline;

    @Column(length = 4000)
    private String briefBody;

    private Instant briefAt;

    /** Day (ISO date) ambient context was last injected into consciousness. */
    @JsonIgnore
    private String ambientDay;

    /** Serialized in-memory activation map, restored after a restart. */
    @JsonIgnore
    @Column(length = 100000)
    private String activationJson;

    public Long getOwnerId() { return ownerId; }
    public void setOwnerId(Long ownerId) { this.ownerId = ownerId; }
    public Provider getProvider() { return provider == null ? Provider.NONE : provider; }
    public void setProvider(Provider provider) { this.provider = provider; }
    public String getClaudeApiKey() { return claudeApiKey; }
    public void setClaudeApiKey(String claudeApiKey) { this.claudeApiKey = claudeApiKey; }
    public String getOllamaModel() { return ollamaModel; }
    public void setOllamaModel(String ollamaModel) { this.ollamaModel = ollamaModel; }

    public String getAvatarId() { return avatarId; }
    public void setAvatarId(String avatarId) { this.avatarId = avatarId; }

    public String getVoiceId() { return voiceId; }
    public void setVoiceId(String voiceId) { this.voiceId = voiceId; }

    public Double getVoiceSpeed() { return voiceSpeed; }
    public void setVoiceSpeed(Double voiceSpeed) { this.voiceSpeed = voiceSpeed; }

    public Double getVoiceVolume() { return voiceVolume; }
    public void setVoiceVolume(Double voiceVolume) { this.voiceVolume = voiceVolume; }

    public Boolean getVoiceReplies() { return voiceReplies; }
    public void setVoiceReplies(Boolean voiceReplies) { this.voiceReplies = voiceReplies; }
    public String getTheme() { return theme; }
    public void setTheme(String theme) { this.theme = theme; }
    public String getThemeFocusKey() { return themeFocusKey; }
    public void setThemeFocusKey(String themeFocusKey) { this.themeFocusKey = themeFocusKey; }
    public Instant getThemeAt() { return themeAt; }
    public void setThemeAt(Instant themeAt) { this.themeAt = themeAt; }
    public Instant getLastSleepAt() { return lastSleepAt; }
    public void setLastSleepAt(Instant lastSleepAt) { this.lastSleepAt = lastSleepAt; }
    public String getBriefHeadline() { return briefHeadline; }
    public void setBriefHeadline(String briefHeadline) { this.briefHeadline = briefHeadline; }
    public String getBriefBody() { return briefBody; }
    public void setBriefBody(String briefBody) { this.briefBody = briefBody; }
    public Instant getBriefAt() { return briefAt; }
    public void setBriefAt(Instant briefAt) { this.briefAt = briefAt; }
    public String getAmbientDay() { return ambientDay; }
    public void setAmbientDay(String ambientDay) { this.ambientDay = ambientDay; }
    public String getActivationJson() { return activationJson; }
    public void setActivationJson(String activationJson) { this.activationJson = activationJson; }
}
