package com.dailytracker.user;

import com.dailytracker.common.DuplicateResourceException;
import com.dailytracker.user.AuthDtos.LoginRequest;
import com.dailytracker.user.AuthDtos.MeResponse;
import com.dailytracker.user.AuthDtos.SignupRequest;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final AuthenticationManager authManager;
    private final OrphanDataClaimer orphanClaimer;
    private final SessionAuthenticator sessions;

    public AuthController(UserRepository users, PasswordEncoder passwordEncoder,
                          AuthenticationManager authManager, OrphanDataClaimer orphanClaimer,
                          SessionAuthenticator sessions) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.authManager = authManager;
        this.orphanClaimer = orphanClaimer;
        this.sessions = sessions;
    }

    @PostMapping("/signup")
    public MeResponse signup(@Valid @RequestBody SignupRequest req,
                             HttpServletRequest request, HttpServletResponse response) {
        String username = req.username().trim();
        if (users.existsByUsername(username)) {
            throw new DuplicateResourceException("Username '" + username + "' is already taken");
        }
        boolean firstAccount = users.count() == 0;

        User user = new User();
        user.setUsername(username);
        user.setPasswordHash(passwordEncoder.encode(req.password()));
        user.setDisplayName(req.displayName() == null ? null : req.displayName().trim());
        user.setApiToken(UUID.randomUUID().toString().replace("-", ""));
        // Someone has to be able to administer a fresh install.
        user.setRole(firstAccount ? Role.ADMIN : Role.USER);
        user = users.save(user);

        // The first family member to sign up inherits all pre-existing data.
        if (firstAccount) {
            orphanClaimer.claimAll(user);
        }

        sessions.establish(user, request, response);
        return MeResponse.of(user);
    }

    @PostMapping("/login")
    public MeResponse login(@Valid @RequestBody LoginRequest req,
                            HttpServletRequest request, HttpServletResponse response) {
        Authentication authentication = authManager.authenticate(
                new UsernamePasswordAuthenticationToken(req.username().trim(), req.password()));
        User user = (User) authentication.getPrincipal();
        sessions.persist(authentication, request, response);
        return MeResponse.of(user);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        SecurityContextHolder.clearContext();
    }

    @GetMapping("/me")
    public ResponseEntity<MeResponse> me(@AuthenticationPrincipal User user) {
        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        // Reload so the response reflects any recent profile edits.
        return users.findById(user.getId())
                .map(u -> ResponseEntity.ok(MeResponse.of(u)))
                .orElseGet(() -> ResponseEntity.status(HttpStatus.UNAUTHORIZED).build());
    }
}
