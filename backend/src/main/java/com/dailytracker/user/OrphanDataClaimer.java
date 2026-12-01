package com.dailytracker.user;

import com.dailytracker.file.StoredFileRepository;
import com.dailytracker.picture.PictureRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * One-time migration helper: assigns all pre-existing rows that have no owner to
 * a user. Called for the very first account created, so the original single-user
 * data becomes that person's data.
 */
@Service
public class OrphanDataClaimer {

    private final StoredFileRepository files;
    private final PictureRepository pictures;

    public OrphanDataClaimer(StoredFileRepository files, PictureRepository pictures) {
        this.files = files;
        this.pictures = pictures;
    }

    @Transactional
    public void claimAll(User owner) {
        files.claimOrphans(owner);
        pictures.claimOrphans(owner);
    }
}
