package com.dailytracker.brain;

import com.dailytracker.common.ResourceNotFoundException;
import com.dailytracker.user.User;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Talking faces: the built-in avatars downloaded by {@code backend/tts/setup.sh}, plus
 * faces each user uploads for their own brain (private to that user).
 */
@Service
public class AvatarService {

    private static final long MAX_BYTES = 80L * 1024 * 1024;
    private static final String CUSTOM_PREFIX = "custom-";

    /** {@code rig} selects per-creator skeleton tweaks in the frontend; {@code custom} faces can be renamed or deleted. */
    public record Avatar(String id, String name, String body, String suggestedVoice, String mood, String rig, boolean custom) {
    }

    private record BuiltIn(Avatar avatar, String file) {
    }

    private static final List<BuiltIn> BUILT_IN = List.of(
            new BuiltIn(new Avatar("ava", "Ava", "F", "af_heart", "happy", "avaturn", false), "avaturn.glb"),
            new BuiltIn(new Avatar("max", "Max", "M", "am_michael", "neutral", "avatarsdk", false), "avatarsdk.glb"));

    private final Path dir;
    private final CustomAvatarRepository customs;

    public AvatarService(@Value("${dailytracker.brain.tts.dir:./data/tts}") String ttsDir, CustomAvatarRepository customs) {
        this.dir = Path.of(ttsDir).toAbsolutePath().resolve("avatars");
        this.customs = customs;
    }

    public List<Avatar> list(User me) {
        List<Avatar> out = new ArrayList<>(BUILT_IN.stream()
                .filter(b -> Files.isRegularFile(dir.resolve(b.file()))).map(BuiltIn::avatar).toList());
        customs.findByOwnerOrderByCreatedAtAsc(me).forEach(c -> out.add(toAvatar(c)));
        return out;
    }

    public Resource model(User me, String id) {
        if (id.startsWith(CUSTOM_PREFIX)) return new FileSystemResource(customDir().resolve(owned(me, id).getStoredName()));
        return BUILT_IN.stream().filter(b -> b.avatar().id().equals(id) && Files.isRegularFile(dir.resolve(b.file())))
                .findFirst().map(b -> (Resource) new FileSystemResource(dir.resolve(b.file())))
                .orElseThrow(() -> new ResourceNotFoundException("Avatar", null));
    }

    public Avatar upload(User me, MultipartFile file, String name, String body, String voice) {
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("Choose a .glb avatar file to upload.");
        if (file.getSize() > MAX_BYTES) throw new IllegalArgumentException("That avatar is over 80 MB — export a lighter version.");
        try {
            byte[] bytes = file.getBytes();
            GlbInspector.Report report = GlbInspector.inspect(bytes);
            Files.createDirectories(customDir());
            String stored = UUID.randomUUID() + ".glb";
            Files.write(customDir().resolve(stored), bytes);

            CustomAvatar c = new CustomAvatar();
            c.setOwner(me);
            c.setStoredName(stored);
            c.setSizeBytes(bytes.length);
            c.setName(cleanName(name, file.getOriginalFilename()));
            c.setBody(cleanBody(body));
            c.setVoice(voice == null || voice.isBlank() ? null : voice.trim());
            c.setRig(report.generator().toLowerCase(Locale.ROOT).contains("avaturn") ? "avaturn" : "none");
            return toAvatar(customs.save(c));
        } catch (IOException e) {
            throw new UncheckedIOException("Could not save the avatar", e);
        }
    }

    public Avatar update(User me, String id, String name, String body, String voice) {
        CustomAvatar c = owned(me, id);
        if (name != null && !name.isBlank()) c.setName(cleanName(name, null));
        if (body != null) c.setBody(cleanBody(body));
        if (voice != null) c.setVoice(voice.isBlank() ? null : voice.trim());
        return toAvatar(customs.save(c));
    }

    public void delete(User me, String id) {
        CustomAvatar c = owned(me, id);
        customs.delete(c);
        try {
            Files.deleteIfExists(customDir().resolve(c.getStoredName()));
        } catch (IOException ignored) {
            // The row is gone; an orphaned file is harmless.
        }
    }

    private CustomAvatar owned(User me, String id) {
        long raw;
        try {
            raw = Long.parseLong(id.substring(CUSTOM_PREFIX.length()));
        } catch (RuntimeException e) {
            throw new ResourceNotFoundException("Avatar", null);
        }
        return customs.findById(raw).filter(c -> c.getOwner() != null && c.getOwner().getId().equals(me.getId()))
                .orElseThrow(() -> new ResourceNotFoundException("Avatar", raw));
    }

    private Avatar toAvatar(CustomAvatar c) {
        return new Avatar(CUSTOM_PREFIX + c.getId(), c.getName(), c.getBody(),
                c.getVoice() != null ? c.getVoice() : ("M".equals(c.getBody()) ? "am_michael" : "af_heart"),
                "neutral", c.getRig(), true);
    }

    private Path customDir() {
        return dir.resolve("custom");
    }

    private static String cleanName(String name, String fallbackFile) {
        String n = name == null || name.isBlank()
                ? (fallbackFile == null ? "My face" : fallbackFile.replaceAll("(?i)\\.glb$", ""))
                : name.trim();
        return n.length() > 40 ? n.substring(0, 40) : n;
    }

    private static String cleanBody(String body) {
        return "M".equalsIgnoreCase(body == null ? "" : body.trim()) ? "M" : "F";
    }
}
