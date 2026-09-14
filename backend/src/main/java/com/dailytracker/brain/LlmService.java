package com.dailytracker.brain;

import com.anthropic.client.AnthropicClient;
import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.anthropic.core.JsonValue;
import com.anthropic.core.http.StreamResponse;
import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.RawMessageStreamEvent;
import com.anthropic.models.messages.StructuredMessage;
import com.anthropic.models.messages.StructuredMessageCreateParams;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.RecordComponent;
import java.lang.reflect.Type;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The brain's generative voice: dreams, region names, theme sentences, answers.
 * Opt-in per user — Claude (API) or Ollama (fully local). Every call returns a
 * typed record via structured output, so callers never parse free text.
 */
@Service
public class LlmService {

    private static final Logger log = LoggerFactory.getLogger(LlmService.class);

    /** Thrown when generation is unavailable or fails; callers degrade gracefully. */
    public static class LlmException extends RuntimeException {
        public LlmException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    private final String claudeModel;
    private final String serverApiKey;
    private final String ollamaUrl;
    private final String ollamaDefaultModel;
    private final ObjectMapper json = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final Map<String, AnthropicClient> claudeClients = new ConcurrentHashMap<>();

    public LlmService(@Value("${dailytracker.brain.claude.model:claude-opus-5}") String claudeModel,
                      @Value("${dailytracker.brain.claude.api-key:}") String serverApiKey,
                      @Value("${dailytracker.brain.ollama.url:http://localhost:11434}") String ollamaUrl,
                      @Value("${dailytracker.brain.ollama.model:llama3.2}") String ollamaDefaultModel) {
        this.claudeModel = claudeModel;
        this.serverApiKey = serverApiKey;
        this.ollamaUrl = ollamaUrl.replaceAll("/+$", "");
        this.ollamaDefaultModel = ollamaDefaultModel;
    }

    public boolean enabled(BrainSettings s) {
        return switch (s.getProvider()) {
            case NONE -> false;
            case CLAUDE -> apiKey(s) != null;
            case OLLAMA -> true;
        };
    }

    public String describe(BrainSettings s) {
        return switch (s.getProvider()) {
            case NONE -> "Off (on-device only)";
            case CLAUDE -> "Claude · " + claudeModel;
            case OLLAMA -> "Ollama · " + ollamaModel(s);
        };
    }

    public String claudeModel() {
        return claudeModel;
    }

    public boolean serverKeyAvailable() {
        return serverApiKey != null && !serverApiKey.isBlank();
    }

    public String ollamaModel(BrainSettings s) {
        return s.getOllamaModel() == null || s.getOllamaModel().isBlank() ? ollamaDefaultModel : s.getOllamaModel();
    }

    /** Installed Ollama models, or null when Ollama is not reachable. */
    public List<String> ollamaModels() {
        try {
            HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(ollamaUrl + "/api/tags"))
                    .timeout(Duration.ofSeconds(3)).GET().build(), HttpResponse.BodyHandlers.ofString());
            List<String> names = new ArrayList<>();
            for (JsonNode m : json.readTree(res.body()).path("models")) names.add(m.path("name").asText());
            return names;
        } catch (Exception e) {
            return null;
        }
    }

    public <T> T generate(BrainSettings s, String system, String prompt, Class<T> type) {
        if (!enabled(s)) throw new LlmException("Generation is turned off for this brain", null);
        return s.getProvider() == BrainSettings.Provider.CLAUDE
                ? claude(s, system, prompt, type)
                : ollama(s, system, prompt, type);
    }

    /**
     * Free-text generation streamed as it is produced; {@code onDelta} receives each chunk.
     * Returns the full text. Used for conversation, where speaking can start on the first sentence.
     */
    public String stream(BrainSettings s, String system, String prompt, java.util.function.Consumer<String> onDelta) {
        if (!enabled(s)) throw new LlmException("Generation is turned off for this brain", null);
        StringBuilder full = new StringBuilder();
        java.util.function.Consumer<String> collect = chunk -> {
            if (chunk == null || chunk.isEmpty()) return;
            full.append(chunk);
            onDelta.accept(chunk);
        };
        if (s.getProvider() == BrainSettings.Provider.CLAUDE) claudeStream(s, system, prompt, collect);
        else ollamaStream(s, system, prompt, collect);
        return full.toString();
    }

    // ----- Claude -----

    private void claudeStream(BrainSettings s, String system, String prompt, java.util.function.Consumer<String> onDelta) {
        AnthropicClient client = claudeClients.computeIfAbsent(apiKey(s),
                key -> AnthropicOkHttpClient.builder().apiKey(key).build());
        MessageCreateParams params = MessageCreateParams.builder()
                .model(claudeModel)
                .maxTokens(4000L)
                .system(system)
                .addUserMessage(prompt)
                .putAdditionalHeader("anthropic-beta", "server-side-fallback-2026-07-01")
                .putAdditionalBodyProperty("fallbacks", JsonValue.from("default"))
                .build();
        try (StreamResponse<RawMessageStreamEvent> response = client.messages().createStreaming(params)) {
            response.stream()
                    .flatMap(event -> event.contentBlockDelta().stream())
                    .flatMap(delta -> delta.delta().text().stream())
                    .forEach(text -> onDelta.accept(text.text()));
        } catch (AnthropicServiceException e) {
            log.warn("Claude stream failed: {}", e.getMessage());
            throw new LlmException("Claude call failed: " + e.getMessage(), e);
        }
    }

    private <T> T claude(BrainSettings s, String system, String prompt, Class<T> type) {
        AnthropicClient client = claudeClients.computeIfAbsent(apiKey(s),
                key -> AnthropicOkHttpClient.builder().apiKey(key).build());
        StructuredMessageCreateParams<T> params = MessageCreateParams.builder()
                .model(claudeModel)
                .maxTokens(16000L)
                .system(system)
                .addUserMessage(prompt)
                .outputConfig(type)
                // Re-run on Anthropic's recommended fallback model if a safety classifier declines.
                .putAdditionalHeader("anthropic-beta", "server-side-fallback-2026-07-01")
                .putAdditionalBodyProperty("fallbacks", JsonValue.from("default"))
                .build();
        try {
            StructuredMessage<T> response = client.messages().create(params);
            Message raw = response.rawMessage();
            if (raw.stopReason().map(r -> "refusal".equals(r.asString())).orElse(false)) {
                throw new LlmException("Claude declined this request", null);
            }
            return response.content().stream()
                    .flatMap(block -> block.text().stream())
                    .map(t -> t.text())
                    .findFirst()
                    .orElseThrow(() -> new LlmException("Claude returned no structured output", null));
        } catch (AnthropicServiceException e) {
            log.warn("Claude call failed: {}", e.getMessage());
            throw new LlmException("Claude call failed: " + e.getMessage(), e);
        }
    }

    private String apiKey(BrainSettings s) {
        if (s.getClaudeApiKey() != null && !s.getClaudeApiKey().isBlank()) return s.getClaudeApiKey().trim();
        return serverKeyAvailable() ? serverApiKey.trim() : null;
    }

    // ----- Ollama -----

    private <T> T ollama(BrainSettings s, String system, String prompt, Class<T> type) {
        try {
            ObjectNode body = json.createObjectNode();
            body.put("model", ollamaModel(s));
            body.put("stream", false);
            body.set("format", schema(type));
            body.putObject("options").put("temperature", 0.8);
            ArrayNode messages = body.putArray("messages");
            messages.addObject().put("role", "system").put("content", system
                    + "\n\nRespond only with JSON matching the provided schema.");
            messages.addObject().put("role", "user").put("content", prompt);
            HttpRequest req = HttpRequest.newBuilder(URI.create(ollamaUrl + "/api/chat"))
                    .timeout(Duration.ofMinutes(4))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)))
                    .build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) {
                throw new LlmException("Ollama returned " + res.statusCode() + ": " + res.body(), null);
            }
            String content = json.readTree(res.body()).path("message").path("content").asText();
            return json.readValue(content, type);
        } catch (LlmException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Ollama call failed: {}", e.toString());
            throw new LlmException("Ollama call failed (is it running at " + ollamaUrl + "?)", e);
        }
    }

    private void ollamaStream(BrainSettings s, String system, String prompt, java.util.function.Consumer<String> onDelta) {
        try {
            ObjectNode body = json.createObjectNode();
            body.put("model", ollamaModel(s));
            body.put("stream", true);
            body.putObject("options").put("temperature", 0.7);
            ArrayNode messages = body.putArray("messages");
            messages.addObject().put("role", "system").put("content", system);
            messages.addObject().put("role", "user").put("content", prompt);
            HttpRequest req = HttpRequest.newBuilder(URI.create(ollamaUrl + "/api/chat"))
                    .timeout(Duration.ofMinutes(4))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)))
                    .build();
            HttpResponse<java.util.stream.Stream<String>> res = http.send(req, HttpResponse.BodyHandlers.ofLines());
            if (res.statusCode() != 200) throw new LlmException("Ollama returned " + res.statusCode(), null);
            try (java.util.stream.Stream<String> lines = res.body()) {
                lines.filter(l -> !l.isBlank()).forEach(line -> {
                    try {
                        onDelta.accept(json.readTree(line).path("message").path("content").asText(""));
                    } catch (IOException e) {
                        throw new java.io.UncheckedIOException(e);
                    }
                });
            }
        } catch (LlmException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Ollama stream failed: {}", e.toString());
            throw new LlmException("Ollama call failed (is it running at " + ollamaUrl + "?)", e);
        }
    }

    /** JSON schema for a record type (strings, numbers, booleans, lists and nested records). */
    private ObjectNode schema(Type type) {
        ObjectNode node = json.createObjectNode();
        if (type instanceof ParameterizedType p && p.getRawType() == List.class) {
            node.put("type", "array");
            node.set("items", schema(p.getActualTypeArguments()[0]));
        } else if (type instanceof Class<?> c && c.isRecord()) {
            node.put("type", "object");
            ObjectNode props = node.putObject("properties");
            ArrayNode required = node.putArray("required");
            for (RecordComponent rc : c.getRecordComponents()) {
                props.set(rc.getName(), schema(rc.getGenericType()));
                required.add(rc.getName());
            }
            node.put("additionalProperties", false);
        } else if (type == int.class || type == Integer.class || type == long.class || type == Long.class) {
            node.put("type", "integer");
        } else if (type == double.class || type == Double.class) {
            node.put("type", "number");
        } else if (type == boolean.class || type == Boolean.class) {
            node.put("type", "boolean");
        } else {
            node.put("type", "string");
        }
        return node;
    }
}
