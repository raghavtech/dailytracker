package com.dailytracker.config;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/**
 * When the Angular bundle is served from Spring Boot's static resources, a
 * browser refresh on a client-side route (e.g. /todos) would otherwise 404.
 * This forwards single-segment, non-API, non-file routes back to index.html so
 * the Angular router can take over.
 */
@Controller
public class SpaForwardController {

    /**
     * The built app's assets carry content hashes, but index.html does not — so a browser
     * that caches it keeps loading yesterday's bundle after a rebuild. Tell it not to.
     */
    @GetMapping(value = {"/", "/{path:^(?!api$)[^\\.]*$}"})
    public String forward(HttpServletResponse response) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, must-revalidate");
        return "forward:/index.html";
    }
}
