package com.dailytracker.user;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.stereotype.Component;

/**
 * Establishes (or refreshes) the logged-in session for a user. Used on login,
 * signup, and after profile changes so {@code /api/auth/me} reflects the latest
 * user details rather than a stale copy held in the session.
 */
@Component
public class SessionAuthenticator {

    private final SecurityContextRepository contextRepository = new HttpSessionSecurityContextRepository();

    public void establish(User user, HttpServletRequest request, HttpServletResponse response) {
        Authentication auth = new UsernamePasswordAuthenticationToken(
                user, null, user.getAuthorities());
        persist(auth, request, response);
    }

    public void persist(Authentication auth, HttpServletRequest request, HttpServletResponse response) {
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(auth);
        SecurityContextHolder.setContext(context);
        contextRepository.saveContext(context, request, response);
    }
}
