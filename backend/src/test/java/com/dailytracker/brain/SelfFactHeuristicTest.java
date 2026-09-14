package com.dailytracker.brain;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SelfFactHeuristicTest {

    @Test
    void learnsBasicFactsFromUnpunctuatedSpeech() {
        List<SelfService.FactCandidate> facts = SelfService.heuristic("so my name is Raghav and I live in Austin "
                + "I work at a fintech startup and my daughter is Mahathi oh and I'm allergic to peanuts");

        List<String> statements = facts.stream().map(SelfService.FactCandidate::statement).toList();
        assertTrue(statements.contains("My name is Raghav"), statements.toString());
        assertTrue(statements.contains("I live in Austin"), statements.toString());
        assertTrue(statements.contains("I work at a fintech startup"), statements.toString());
        assertTrue(statements.contains("My daughter is Mahathi"), statements.toString());
        assertTrue(statements.contains("I am allergic to peanuts"), statements.toString());
        assertEquals("IDENTITY", facts.stream().filter(f -> f.statement().startsWith("My name")).findFirst().orElseThrow().category());
    }

    @Test
    void guessesCategoriesFromWording() {
        assertEquals("IDENTITY", SelfService.guessCategory("I'm 38 years old"));
        assertEquals("HEALTH", SelfService.guessCategory("I'm vegetarian"));
        assertEquals("ROUTINE", SelfService.guessCategory("I run every morning before 7"));
        assertEquals("FAMILY", SelfService.guessCategory("My sister Noor is an architect"));
        assertEquals("OTHER", SelfService.guessCategory("Quantum things fascinate me deeply"));
    }

    @Test
    void unknownCategoriesBecomeOther() {
        assertEquals("OTHER", SelfService.normalizeCategory("hobbies"));
        assertEquals("FAMILY", SelfService.normalizeCategory(" family "));
    }
}
