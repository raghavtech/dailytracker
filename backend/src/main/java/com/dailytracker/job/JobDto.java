package com.dailytracker.job;

/** Client-facing view of a background job's progress. */
public record JobDto(String id, String type, String state, int total, int done, int percent, String message) {

    public static JobDto of(Job job) {
        int pct = job.getTotal() == 0 ? 100 : (int) Math.round(job.getDone() * 100.0 / job.getTotal());
        return new JobDto(job.getId(), job.getType().name(), job.getState().name(),
                job.getTotal(), job.getDone(), pct, job.getMessage());
    }
}
