package com.dailytracker.video;

import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/video-folders")
public class VideoFolderController {

    private final VideoFolderRepository folders;
    private final VideoRepository videos;

    public VideoFolderController(VideoFolderRepository folders, VideoRepository videos) {
        this.folders = folders;
        this.videos = videos;
    }

    @GetMapping
    public List<VideoFolder> list(@AuthenticationPrincipal User me) {
        return folders.findByOwnerOrderByNameAsc(me);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public VideoFolder create(@AuthenticationPrincipal User me, @Valid @RequestBody VideoFolder input) {
        VideoFolder folder = new VideoFolder();
        folder.setOwner(me);
        folder.setName(input.getName().trim());
        return folders.save(folder);
    }

    @PutMapping("/{id}")
    public VideoFolder rename(@AuthenticationPrincipal User me, @PathVariable Long id,
                             @Valid @RequestBody VideoFolder input) {
        VideoFolder folder = Ownership.requireOwned(folders.findById(id), me, "VideoFolder", id);
        folder.setName(input.getName().trim());
        return folders.save(folder);
    }

    /** Deletes the folder and unfiles its videos (the files themselves are kept). */
    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        VideoFolder folder = Ownership.requireOwned(folders.findById(id), me, "VideoFolder", id);
        videos.clearFolder(me, folder.getId());
        folders.delete(folder);
        return ResponseEntity.noContent().build();
    }
}
