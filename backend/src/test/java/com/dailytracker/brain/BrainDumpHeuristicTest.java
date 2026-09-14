package com.dailytracker.brain;

import com.dailytracker.brain.BrainDtos.DumpItem;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BrainDumpHeuristicTest {

    @Test
    void splitsUnpunctuatedSpeechIntoKindedItems() {
        List<DumpItem> items = BrainDumpService.heuristic("okay so um I need to email Jonah tomorrow about the decoder thing "
                + "and also I was thinking maybe my blitz games fall apart because I memorize openings but don't generalize "
                + "oh and I have to book the Lisbon flights next week before prices go up "
                + "and my goal this year is to finally play the whole fifth suite from memory "
                + "anyway I remember when grandma played the sarabande at Christmas");

        assertEquals(5, items.size());
        assertEquals("TODO", items.get(0).kind());
        assertEquals(1, items.get(0).dueInDays());
        assertTrue(items.get(0).title().startsWith("I need to email Jonah"));
        assertEquals("THOUGHT", items.get(1).kind());
        assertEquals("TODO", items.get(2).kind());
        assertEquals(7, items.get(2).dueInDays());
        assertEquals("GOAL", items.get(3).kind());
        assertEquals("MEMORY", items.get(4).kind());
    }
}
