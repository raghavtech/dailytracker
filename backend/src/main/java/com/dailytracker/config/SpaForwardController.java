package com.dailytracker.config;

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

    @GetMapping(value = {"/", "/{path:^(?!api$)[^\\.]*$}"})
    public String forward() {
        return "forward:/index.html";
    }
}
