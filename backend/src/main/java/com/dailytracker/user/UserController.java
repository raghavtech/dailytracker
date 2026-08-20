package com.dailytracker.user;

import com.dailytracker.common.ResourceNotFoundException;
import com.dailytracker.storage.StorageService;
import com.dailytracker.user.AuthDtos.UserSummary;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.List;

/** Lists family members and serves their avatars. */
@RestController
@RequestMapping("/api/users")
public class UserController {

    private final UserRepository users;
    private final StorageService storage;
    private final String avatarDir;

    public UserController(UserRepository users, StorageService storage,
                          @Value("${dailytracker.storage.avatars}") String avatarDir) {
        this.users = users;
        this.storage = storage;
        this.avatarDir = avatarDir;
    }

    @GetMapping
    public List<UserSummary> list() {
        return users.findAllByOrderByDisplayNameAscUsernameAsc()
                .stream().map(UserSummary::of).toList();
    }

    /** Streams a family member's avatar image inline (visible to any signed-in user). */
    @GetMapping("/{id}/avatar")
    public ResponseEntity<Resource> avatar(@PathVariable Long id) {
        User user = users.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("User", id));
        if (user.getAvatarStoredName() == null) {
            throw new ResourceNotFoundException("Avatar", id);
        }
        Resource resource = storage.load(avatarDir, user.getAvatarStoredName());
        String contentType = user.getAvatarContentType() != null
                ? user.getAvatarContentType() : MediaType.IMAGE_JPEG_VALUE;
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(contentType))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(7)).cachePrivate())
                .body(resource);
    }
}
