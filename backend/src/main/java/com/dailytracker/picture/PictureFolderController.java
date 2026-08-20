package com.dailytracker.picture;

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
@RequestMapping("/api/picture-folders")
public class PictureFolderController {

    private final PictureFolderRepository folders;
    private final PictureRepository pictures;

    public PictureFolderController(PictureFolderRepository folders, PictureRepository pictures) {
        this.folders = folders;
        this.pictures = pictures;
    }

    @GetMapping
    public List<PictureFolder> list(@AuthenticationPrincipal User me) {
        return folders.findByOwnerOrderByNameAsc(me);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public PictureFolder create(@AuthenticationPrincipal User me, @Valid @RequestBody PictureFolder input) {
        PictureFolder folder = new PictureFolder();
        folder.setOwner(me);
        folder.setName(input.getName().trim());
        return folders.save(folder);
    }

    @PutMapping("/{id}")
    public PictureFolder rename(@AuthenticationPrincipal User me, @PathVariable Long id,
                                @Valid @RequestBody PictureFolder input) {
        PictureFolder folder = Ownership.requireOwned(folders.findById(id), me, "PictureFolder", id);
        folder.setName(input.getName().trim());
        return folders.save(folder);
    }

    /** Deletes the folder and unfiles its pictures (the images themselves are kept). */
    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        PictureFolder folder = Ownership.requireOwned(folders.findById(id), me, "PictureFolder", id);
        pictures.clearFolder(me, folder.getId());
        folders.delete(folder);
        return ResponseEntity.noContent().build();
    }
}
