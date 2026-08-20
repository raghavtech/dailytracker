package com.dailytracker.dns;

import com.dailytracker.common.ResourceNotFoundException;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/blocklists")
public class BlocklistController {

    private final BlocklistRepository repository;
    private final DeviceBlockRepository deviceBlocks;
    private final DnsFilterService filter;

    public BlocklistController(BlocklistRepository repository, DeviceBlockRepository deviceBlocks,
                              DnsFilterService filter) {
        this.repository = repository;
        this.deviceBlocks = deviceBlocks;
        this.filter = filter;
    }

    @GetMapping
    public List<Blocklist> list() {
        return repository.findAllByOrderByNameAsc();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Blocklist create(@Valid @RequestBody Blocklist input) {
        Blocklist bl = new Blocklist();
        bl.setName(input.getName().trim());
        bl.setDomains(input.getDomains());
        Blocklist saved = repository.save(bl);
        filter.reload();
        return saved;
    }

    @PutMapping("/{id}")
    public Blocklist update(@PathVariable Long id, @Valid @RequestBody Blocklist input) {
        Blocklist existing = repository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Blocklist", id));
        existing.setName(input.getName().trim());
        existing.setDomains(input.getDomains());
        Blocklist saved = repository.save(existing);
        filter.reload();
        return saved;
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        if (!repository.existsById(id)) {
            throw new ResourceNotFoundException("Blocklist", id);
        }
        deviceBlocks.deleteByBlocklistId(id);
        repository.deleteById(id);
        filter.reload();
        return ResponseEntity.noContent().build();
    }
}
