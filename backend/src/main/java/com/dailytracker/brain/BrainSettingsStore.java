package com.dailytracker.brain;

import org.springframework.stereotype.Component;

/** Get-or-create access to a user's {@link BrainSettings}. */
@Component
public class BrainSettingsStore {

    private final BrainSettingsRepository repository;

    public BrainSettingsStore(BrainSettingsRepository repository) {
        this.repository = repository;
    }

    public synchronized BrainSettings get(Long ownerId) {
        return repository.findByOwnerId(ownerId).orElseGet(() -> {
            BrainSettings s = new BrainSettings();
            s.setOwnerId(ownerId);
            return repository.save(s);
        });
    }

    public BrainSettings save(BrainSettings s) {
        return repository.save(s);
    }
}
