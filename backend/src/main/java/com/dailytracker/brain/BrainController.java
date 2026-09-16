package com.dailytracker.brain;

import com.dailytracker.brain.BrainDtos.*;
import com.dailytracker.user.User;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.Executor;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

@RestController
@RequestMapping("/api/brain")
public class BrainController {

    private final BrainService brain;
    private final BrainDumpService dumps;

    private final SelfService self;
    private final SpeechService speech;
    private final AvatarService avatars;
    private final Executor chatExecutor;

    public BrainController(BrainService brain, BrainDumpService dumps, SelfService self, SpeechService speech,
                           AvatarService avatars, @Qualifier("chatExecutor") Executor chatExecutor) {
        this.brain = brain;
        this.dumps = dumps;
        this.self = self;
        this.speech = speech;
        this.avatars = avatars;
        this.chatExecutor = chatExecutor;
    }

    /** Whether the natural (neural, on-device) voice is installed, and its voices. */
    @GetMapping("/voice")
    public Map<String, Object> voice() {
        return Map.of("natural", speech.available(), "voices", speech.voices(), "defaultVoice", SpeechService.DEFAULT_VOICE);
    }

    public record SpeakRequest(String text, String voice, Double speed) {
    }

    @PostMapping(value = "/voice/speak", produces = "audio/wav")
    public ResponseEntity<byte[]> speak(@RequestBody SpeakRequest req) {
        byte[] wav = speech.speak(req.text(), req.voice(), req.speed() == null ? 1.0 : req.speed());
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("audio/wav"))
                .header("Cache-Control", "private, max-age=3600").body(wav);
    }

    @GetMapping("/overview")
    public Overview overview(@AuthenticationPrincipal User me) {
        return brain.overview(me);
    }

    @GetMapping("/consciousness")
    public ConsciousnessDto consciousness(@AuthenticationPrincipal User me) {
        return brain.consciousness(me.getId());
    }

    @GetMapping("/brief")
    public BriefDto brief(@AuthenticationPrincipal User me) {
        return brain.brief(me);
    }

    @GetMapping("/regions/{id}/graph")
    public GraphDto regionGraph(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return brain.regionGraph(me, id);
    }

    @GetMapping("/thoughts/{id}")
    public ThoughtDetail thought(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return brain.detail(me, id);
    }

    @GetMapping("/thoughts/{id}/graph")
    public GraphDto thoughtGraph(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return brain.thoughtGraph(me, id);
    }

    @GetMapping("/thoughts/search")
    public List<FocusDto> search(@AuthenticationPrincipal User me, @RequestParam String q) {
        return brain.search(me, q);
    }

    @PostMapping("/thoughts/{id}/activate")
    public ResponseEntity<Void> activate(@AuthenticationPrincipal User me, @PathVariable Long id) {
        brain.activate(me, id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/thoughts")
    @ResponseStatus(HttpStatus.CREATED)
    public CompletableFuture<ThoughtDetail> capture(@AuthenticationPrincipal User me, @RequestBody CaptureRequest req) {
        return brain.capture(me, req);
    }

    @DeleteMapping("/thoughts/{id}")
    public CompletableFuture<ResponseEntity<Void>> forget(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return brain.forget(me, id).thenApply(v -> ResponseEntity.noContent().build());
    }

    @PostMapping("/thoughts/{id}/dream")
    public CompletableFuture<ThoughtDetail> dreamFrom(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return brain.dreamFrom(me, id);
    }

    @PostMapping("/synapses")
    public CompletableFuture<LinkDto> link(@AuthenticationPrincipal User me, @RequestBody LinkRequest req) {
        return brain.link(me, req);
    }

    @DeleteMapping("/synapses/{id}")
    public CompletableFuture<ResponseEntity<Void>> unlink(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return brain.unlink(me, id).thenApply(v -> ResponseEntity.noContent().build());
    }

    @GetMapping("/insights")
    public List<InsightDto> insights(@AuthenticationPrincipal User me) {
        return brain.insightList(me);
    }

    @PostMapping("/insights/{id}/feedback")
    public CompletableFuture<ResponseEntity<InsightDto>> feedback(@AuthenticationPrincipal User me, @PathVariable Long id,
                                                                  @RequestBody FeedbackRequest req) {
        return brain.feedback(me, id, req.action()).thenApply(i -> i == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(i));
    }

    @GetMapping("/fading")
    public List<FadingDto> fading(@AuthenticationPrincipal User me) {
        return brain.fading(me);
    }

    @GetMapping("/events")
    public List<EventDto> events(@AuthenticationPrincipal User me, @RequestParam(required = false) Long after) {
        return brain.events(me, after);
    }

    @PostMapping("/sleep")
    public Map<String, Object> sleep(@AuthenticationPrincipal User me) {
        return Map.of("started", brain.sleepNow(me));
    }

    @PostMapping("/ask")
    public AskResponse ask(@AuthenticationPrincipal User me, @RequestBody AskRequest req) {
        return brain.ask(me, req);
    }

    /** Organizes a spoken/typed brain dump into proposed items (nothing saved). */
    @PostMapping("/dump")
    public DumpPlan organizeDump(@AuthenticationPrincipal User me, @RequestBody DumpRequest req) {
        return dumps.organize(me, req.transcript());
    }

    @PostMapping("/dump/commit")
    public DumpResult commitDump(@AuthenticationPrincipal User me, @RequestBody DumpCommit req) {
        return dumps.commit(me, req.items(), req.selfFacts());
    }

    /** What the brain knows about its owner. */
    @GetMapping("/self")
    public List<SelfFactDto> selfFacts(@AuthenticationPrincipal User me) {
        return self.list(me.getId()).stream().map(BrainController::fact).toList();
    }

    @PostMapping("/self")
    public SelfFactDto addSelfFact(@AuthenticationPrincipal User me, @RequestBody SelfFactItem req) {
        return fact(self.remember(me.getId(), req.category(), req.statement(), "MANUAL"));
    }

    @PutMapping("/self/{id}")
    public SelfFactDto updateSelfFact(@AuthenticationPrincipal User me, @PathVariable Long id, @RequestBody SelfFactItem req) {
        return fact(self.update(me.getId(), id, req.category(), req.statement()));
    }

    @DeleteMapping("/self/{id}")
    public ResponseEntity<Void> forgetSelfFact(@AuthenticationPrincipal User me, @PathVariable Long id) {
        self.forget(me.getId(), id);
        return ResponseEntity.noContent().build();
    }

    private static SelfFactDto fact(SelfFact f) {
        return new SelfFactDto(f.getId(), f.getCategory(), f.getStatement(), f.getSource(), f.getUpdatedAt());
    }

    /**
     * Server-sent events: {@code sources} (closest thoughts), then {@code delta} chunks of the
     * answer as they are generated, then {@code done}, and finally {@code learned} when the
     * exchange added or strengthened thoughts — or {@code error}.
     */
    @PostMapping(value = "/ask/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter askStream(@AuthenticationPrincipal User me, @RequestBody AskRequest req) {
        SseEmitter emitter = new SseEmitter(Duration.ofMinutes(5).toMillis());
        chatExecutor.execute(() -> {
            try {
                brain.askStream(me, req, new BrainService.AnswerSink() {
                    public void sources(List<FocusDto> sources) { send(emitter, "sources", sources); }
                    public void delta(String text) { send(emitter, "delta", Map.of("text", text)); }
                    public void done(String answer, boolean byModel) {
                        send(emitter, "done", Map.of("answer", answer, "byModel", byModel));
                    }

                    public void learned(ConversationLearner.Learned learned) { send(emitter, "learned", learned); }
                });
                emitter.complete();
            } catch (Exception e) {
                String message = e instanceof IllegalArgumentException || e instanceof LlmService.LlmException
                        ? e.getMessage() : "Something went wrong answering that";
                send(emitter, "error", Map.of("message", message == null ? "Something went wrong" : message));
                emitter.complete();
            }
        });
        return emitter;
    }

    private static void send(SseEmitter emitter, String event, Object data) {
        try {
            emitter.send(SseEmitter.event().name(event).data(data, MediaType.APPLICATION_JSON));
        } catch (IOException | IllegalStateException e) {
            // Client went away (e.g. the user interrupted); the rest of the answer is dropped.
            throw new IllegalStateException("client disconnected", e);
        }
    }

    // ----- Avatars -----

    /** Talking faces: built-in avatars plus the user's own uploads. */
    @GetMapping("/avatars")
    public List<AvatarService.Avatar> avatars(@AuthenticationPrincipal User me) {
        return avatars.list(me);
    }

    @GetMapping(value = "/avatars/{id}/model", produces = "model/gltf-binary")
    public ResponseEntity<org.springframework.core.io.Resource> avatarModel(@AuthenticationPrincipal User me, @PathVariable String id) {
        return ResponseEntity.ok().header("Cache-Control", "private, max-age=86400")
                .contentType(MediaType.parseMediaType("model/gltf-binary")).body(avatars.model(me, id));
    }

    /** Uploads a GLB face; rejected with an explanation if it can't lip-sync. */
    @PostMapping("/avatars")
    @ResponseStatus(HttpStatus.CREATED)
    public AvatarService.Avatar uploadAvatar(@AuthenticationPrincipal User me, @RequestParam("file") MultipartFile file,
                                             @RequestParam(value = "name", required = false) String name,
                                             @RequestParam(value = "body", required = false) String body,
                                             @RequestParam(value = "voice", required = false) String voice) {
        return avatars.upload(me, file, name, body, voice);
    }

    public record AvatarUpdate(String name, String body, String voice) {
    }

    @PutMapping("/avatars/{id}")
    public AvatarService.Avatar updateAvatar(@AuthenticationPrincipal User me, @PathVariable String id, @RequestBody AvatarUpdate req) {
        return avatars.update(me, id, req.name(), req.body(), req.voice());
    }

    @DeleteMapping("/avatars/{id}")
    public ResponseEntity<Void> deleteAvatar(@AuthenticationPrincipal User me, @PathVariable String id) {
        avatars.delete(me, id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/settings")
    public SettingsDto settings(@AuthenticationPrincipal User me) {
        return brain.settingsDto(me);
    }

    @PutMapping("/settings")
    public SettingsDto updateSettings(@AuthenticationPrincipal User me, @RequestBody SettingsUpdate req) {
        return brain.updateSettings(me, req);
    }

    @ExceptionHandler(LlmService.LlmException.class)
    public ResponseEntity<Map<String, Object>> llmUnavailable(LlmService.LlmException ex) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of(
                "timestamp", Instant.now().toString(), "status", 503, "error", "Service Unavailable", "message", ex.getMessage()));
    }
}
