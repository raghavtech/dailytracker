package com.dailytracker.job;

import com.dailytracker.common.ResourceNotFoundException;
import com.dailytracker.user.User;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/jobs")
public class JobController {

    private final JobRegistry registry;

    public JobController(JobRegistry registry) {
        this.registry = registry;
    }

    /** All of the current user's recent/running jobs — used to resume progress after navigating back. */
    @GetMapping
    public List<JobDto> list(@AuthenticationPrincipal User me) {
        return registry.forOwner(me.getId()).stream().map(JobDto::of).toList();
    }

    @GetMapping("/{id}")
    public JobDto get(@AuthenticationPrincipal User me, @PathVariable String id) {
        Job job = registry.get(id);
        if (job == null || !job.getOwnerId().equals(me.getId())) {
            throw new ResourceNotFoundException("Job", null);
        }
        return JobDto.of(job);
    }
}
