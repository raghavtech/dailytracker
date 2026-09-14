package com.dailytracker.brain;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Natural, human-sounding speech from an on-device neural voice (Kokoro). Installed
 * separately by {@code backend/tts/setup.sh}; when it isn't, the browser's built-in
 * voices are used instead. One long-lived Python process serves all requests, so the
 * model loads once; recent clips are cached so replays are instant.
 */
@Service
public class SpeechService {

    private static final Logger log = LoggerFactory.getLogger(SpeechService.class);
    public static final String DEFAULT_VOICE = "af_heart";
    private static final int MAX_CHARS = 1200;
    private static final List<String> RECOMMENDED = List.of("af_heart", "af_bella", "am_michael", "am_fenrir", "bf_emma", "bm_george");

    public record Voice(String id, String label) {
    }

    private final Path dir;
    private final ObjectMapper json = new ObjectMapper();
    private final Map<String, byte[]> cache = new LinkedHashMap<>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, byte[]> eldest) {
            return size() > 60;
        }
    };
    private Process process;
    private BufferedWriter toProcess;
    private BufferedReader fromProcess;
    private List<String> voiceIds = List.of();

    public SpeechService(@Value("${dailytracker.brain.tts.dir:./data/tts}") String dir) {
        this.dir = Path.of(dir).toAbsolutePath();
    }

    /** True when the neural voice is installed on this server. */
    public boolean available() {
        return Files.isExecutable(python()) && Files.isRegularFile(dir.resolve("kokoro-v1.0.onnx"))
                && Files.isRegularFile(dir.resolve("voices-v1.0.bin"));
    }

    public synchronized List<Voice> voices() {
        if (!available()) return List.of();
        try {
            ensureStarted();
        } catch (IOException e) {
            log.warn("Natural voice failed to start: {}", e.toString());
            return List.of();
        }
        List<Voice> out = new ArrayList<>();
        RECOMMENDED.stream().filter(voiceIds::contains).forEach(id -> out.add(new Voice(id, label(id))));
        voiceIds.stream()
                .filter(id -> id.matches("^[ab][fm]_.+") && !RECOMMENDED.contains(id) && !id.equals("am_santa"))
                .forEach(id -> out.add(new Voice(id, label(id))));
        return out;
    }

    /** 24 kHz mono WAV of the text in the given voice. */
    public synchronized byte[] speak(String text, String voice, double speed) {
        if (!available()) throw new IllegalStateException("The natural voice isn't installed on this server");
        String clean = text == null ? "" : text.replaceAll("[*_#`>]+", "").replaceAll("\\s+", " ").trim();
        if (clean.isEmpty()) throw new IllegalArgumentException("Nothing to say");
        if (clean.length() > MAX_CHARS) clean = clean.substring(0, MAX_CHARS);
        double rate = Math.max(0.7, Math.min(1.4, speed <= 0 ? 1.0 : speed));
        String key = voice + "|" + rate + "|" + clean;
        byte[] cached = cache.get(key);
        if (cached != null) return cached;

        Path out = null;
        try {
            ensureStarted();
            String chosen = voiceIds.contains(voice) ? voice : DEFAULT_VOICE;
            out = Files.createTempFile("brain-voice-", ".wav");
            Map<String, Object> req = Map.of("text", clean, "voice", chosen, "speed", rate, "out", out.toString());
            toProcess.write(json.writeValueAsString(req));
            toProcess.newLine();
            toProcess.flush();
            String line = fromProcess.readLine();
            if (line == null) throw new IOException("voice process exited");
            JsonNode res = json.readTree(line);
            if (!res.path("ok").asBoolean()) throw new IOException(res.path("error").asText("synthesis failed"));
            byte[] wav = Files.readAllBytes(out);
            cache.put(key, wav);
            return wav;
        } catch (IOException e) {
            stop();
            throw new IllegalStateException("Natural voice failed: " + e.getMessage(), e);
        } finally {
            if (out != null) {
                try {
                    Files.deleteIfExists(out);
                } catch (IOException ignored) {
                    // temp file; the OS will clean it up
                }
            }
        }
    }

    private void ensureStarted() throws IOException {
        if (process != null && process.isAlive()) return;
        Path script = dir.resolve("kokoro_server.py");
        try (InputStream in = new ClassPathResource("tts/kokoro_server.py").getInputStream()) {
            Files.copy(in, script, StandardCopyOption.REPLACE_EXISTING);
        }
        ProcessBuilder pb = new ProcessBuilder(python().toString(), script.toString(),
                dir.resolve("kokoro-v1.0.onnx").toString(), dir.resolve("voices-v1.0.bin").toString())
                .directory(dir.toFile())
                .redirectError(ProcessBuilder.Redirect.appendTo(dir.resolve("voice.log").toFile()));
        process = pb.start();
        toProcess = new BufferedWriter(new OutputStreamWriter(process.getOutputStream(), StandardCharsets.UTF_8));
        fromProcess = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8));
        String ready = fromProcess.readLine();
        if (ready == null) {
            stop();
            throw new IOException("voice process exited during startup; see " + dir.resolve("voice.log"));
        }
        List<String> ids = new ArrayList<>();
        json.readTree(ready).path("voices").forEach(v -> ids.add(v.asText()));
        voiceIds = ids;
        log.info("Natural voice ready ({} voices)", ids.size());
    }

    @PreDestroy
    public synchronized void stop() {
        if (process != null) process.destroy();
        process = null;
    }

    private Path python() {
        return dir.resolve("venv/bin/python");
    }

    private static String label(String id) {
        String name = id.substring(3);
        name = Character.toUpperCase(name.charAt(0)) + name.substring(1).toLowerCase(Locale.ROOT);
        String accent = id.charAt(0) == 'b' ? "British" : "American";
        String gender = id.charAt(1) == 'f' ? "female" : "male";
        return name + " · " + accent + " " + gender + (id.equals(DEFAULT_VOICE) ? " (warmest)" : "");
    }
}
