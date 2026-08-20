package com.dailytracker.user;

import com.dailytracker.common.DuplicateResourceException;
import com.dailytracker.storage.StorageService;
import com.dailytracker.user.AuthDtos.MeResponse;
import com.dailytracker.user.AuthDtos.PasswordChangeRequest;
import com.dailytracker.user.AuthDtos.ProfileUpdateRequest;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** Lets the signed-in user edit their own account: name, username, password, avatar. */
@RestController
@RequestMapping("/api/profile")
public class ProfileController {

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final SessionAuthenticator sessions;
    private final StorageService storage;
    private final String avatarDir;

    public ProfileController(UserRepository users, PasswordEncoder passwordEncoder,
                             SessionAuthenticator sessions, StorageService storage,
                             @Value("${dailytracker.storage.avatars}") String avatarDir) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.sessions = sessions;
        this.storage = storage;
        this.avatarDir = avatarDir;
    }

    @PutMapping
    public MeResponse updateProfile(@AuthenticationPrincipal User me, @Valid @RequestBody ProfileUpdateRequest req,
                                    HttpServletRequest request, HttpServletResponse response) {
        User user = users.findById(me.getId()).orElseThrow();
        String username = req.username().trim();
        if (!username.equalsIgnoreCase(user.getUsername()) && users.existsByUsername(username)) {
            throw new DuplicateResourceException("Username '" + username + "' is already taken");
        }
        user.setUsername(username);
        user.setDisplayName(req.displayName() == null ? null : req.displayName().trim());
        user = users.save(user);
        sessions.establish(user, request, response);
        return MeResponse.of(user);
    }

    @PutMapping("/password")
    public MeResponse changePassword(@AuthenticationPrincipal User me, @Valid @RequestBody PasswordChangeRequest req,
                                     HttpServletRequest request, HttpServletResponse response) {
        User user = users.findById(me.getId()).orElseThrow();
        if (!passwordEncoder.matches(req.currentPassword(), user.getPasswordHash())) {
            throw new IllegalArgumentException("Current password is incorrect");
        }
        user.setPasswordHash(passwordEncoder.encode(req.newPassword()));
        user = users.save(user);
        sessions.establish(user, request, response);
        return MeResponse.of(user);
    }

    @PostMapping("/avatar")
    public MeResponse uploadAvatar(@AuthenticationPrincipal User me,
                                   @RequestParam("file") MultipartFile file,
                                   HttpServletRequest request, HttpServletResponse response) {
        if (file.isEmpty() || file.getContentType() == null || !file.getContentType().startsWith("image/")) {
            throw new IllegalArgumentException("Please upload an image file");
        }
        User user = users.findById(me.getId()).orElseThrow();
        String previous = user.getAvatarStoredName();
        String storedName = storage.store(avatarDir, file);
        user.setAvatarStoredName(storedName);
        user.setAvatarContentType(file.getContentType());
        user = users.save(user);
        if (previous != null) {
            storage.delete(avatarDir, previous); // best-effort cleanup of the old file
        }
        sessions.establish(user, request, response);
        return MeResponse.of(user);
    }

    @DeleteMapping("/avatar")
    public MeResponse removeAvatar(@AuthenticationPrincipal User me,
                                   HttpServletRequest request, HttpServletResponse response) {
        User user = users.findById(me.getId()).orElseThrow();
        String previous = user.getAvatarStoredName();
        user.setAvatarStoredName(null);
        user.setAvatarContentType(null);
        user = users.save(user);
        if (previous != null) {
            storage.delete(avatarDir, previous);
        }
        sessions.establish(user, request, response);
        return MeResponse.of(user);
    }
}
