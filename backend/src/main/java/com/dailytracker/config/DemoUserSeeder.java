package com.dailytracker.config;

import com.dailytracker.article.Article;
import com.dailytracker.article.ArticleRepository;
import com.dailytracker.brain.ActivationEngine;
import com.dailytracker.brain.BrainIngestService;
import com.dailytracker.brain.BrainSettings;
import com.dailytracker.brain.BrainSettingsStore;
import com.dailytracker.brain.LlmService;
import com.dailytracker.brain.SelfService;
import com.dailytracker.brain.Thought;
import com.dailytracker.brain.ThoughtRepository;
import com.dailytracker.contact.Contact;
import com.dailytracker.contact.ContactRepository;
import com.dailytracker.goal.Goal;
import com.dailytracker.goal.GoalRepository;
import com.dailytracker.memory.MemoryItem;
import com.dailytracker.memory.MemoryItemRepository;
import com.dailytracker.note.Note;
import com.dailytracker.note.NoteRepository;
import com.dailytracker.todo.Todo;
import com.dailytracker.todo.TodoRepository;
import com.dailytracker.user.Role;
import com.dailytracker.user.User;
import com.dailytracker.user.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Creates a fully populated demo account — a fictional polymath researcher — so the
 * Second Brain has a rich, interlinked mind to explore. Runs only when
 * {@code dailytracker.demo-user.enabled=true} and the account doesn't exist yet.
 * All people, organisations and events are invented; bookmarks point at real papers.
 */
@Component
@ConditionalOnProperty(name = "dailytracker.demo-user.enabled", havingValue = "true")
public class DemoUserSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DemoUserSeeder.class);

    static final String USERNAME = "iris";
    static final String PASSWORD = "curious-mind-2026";

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final NoteRepository notes;
    private final MemoryItemRepository memories;
    private final ArticleRepository articles;
    private final GoalRepository goals;
    private final TodoRepository todos;
    private final ContactRepository contacts;
    private final BrainIngestService ingest;
    private final BrainSettingsStore brainSettings;
    private final ThoughtRepository thoughts;
    private final ActivationEngine activation;
    private final LlmService llm;
    private final SelfService self;

    public DemoUserSeeder(UserRepository users, PasswordEncoder passwordEncoder, NoteRepository notes,
                          MemoryItemRepository memories, ArticleRepository articles, GoalRepository goals,
                          TodoRepository todos, ContactRepository contacts, BrainIngestService ingest,
                          BrainSettingsStore brainSettings, ThoughtRepository thoughts, ActivationEngine activation,
                          LlmService llm, SelfService self) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.notes = notes;
        this.memories = memories;
        this.articles = articles;
        this.goals = goals;
        this.todos = todos;
        this.contacts = contacts;
        this.ingest = ingest;
        this.brainSettings = brainSettings;
        this.thoughts = thoughts;
        this.activation = activation;
        this.llm = llm;
        this.self = self;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (users.existsByUsername(USERNAME)) return;

        User iris = new User();
        iris.setUsername(USERNAME);
        iris.setDisplayName("Dr. Iris Calloway");
        iris.setPasswordHash(passwordEncoder.encode(PASSWORD));
        iris.setApiToken(UUID.randomUUID().toString().replace("-", ""));
        iris.setRole(Role.USER);
        iris = users.save(iris);
        final User me = iris;
        LocalDate today = LocalDate.now();

        // If a local Ollama is running, let the demo brain dream out of the box.
        List<String> models = llm.ollamaModels();
        if (models != null && !models.isEmpty()) {
            BrainSettings s = brainSettings.get(me.getId());
            s.setProvider(BrainSettings.Provider.OLLAMA);
            s.setOllamaModel(models.stream().filter(m -> m.contains("3b")).findFirst().orElse(models.get(0)));
            brainSettings.save(s);
        }

        // ----- Contacts -----
        contact(me, "Jonah Park", "Quantum information theorist", "Institute for Coherent Systems", "Collaborator",
                "quantum,error-correction", "Co-derived the decoder-as-inference view on a whiteboard years ago. Thinks in "
                        + "stabilizers. Best person to pressure-test the idea that superposition in neural nets is an error-correcting code.");
        contact(me, "Lena Fischer", "Program officer", "Open Horizons Foundation", "Funder",
                "lab,grants", "Runs the frontier-science grants track. Candid: 'reviewers fund legibility, not ambition'. "
                        + "Renewal for Tessellate Lab due this month.");
        contact(me, "Anand Rao", "Professor of theoretical physics (emeritus)", "Kestrel University", "Mentor",
                "physics,mentor", "My PhD advisor. Taught me to derive everything twice — once formally, once with a picture.");
        contact(me, "Sofia Marin", "Research engineer candidate", "Previously compiler infrastructure", "Candidate",
                "lab,hiring", "Built a JIT for a DSP language. Strong systems taste; curious whether she can move into "
                        + "interpretability tooling. Interview this week.");
        contact(me, "Noor Calloway", "Architect", null, "Sister", "family",
                "Getting married in Lisbon next June. Wants me to play the Bach Sarabande at the ceremony.");
        contact(me, "Tomás Herrera", "Cellist, teacher", "Conservatorio Libre", "Cello teacher", "cello,music",
                "Obsessed with slow practice and intonation drones. 'If you can't play it slowly, you can't play it.'");
        contact(me, "Priya Venkat", "Sanskrit scholar and tutor", null, "Tutor", "sanskrit,linguistics",
                "Weekly Pāṇini sessions. Frames the Aṣṭādhyāyī as software: rules, meta-rules, and conflict resolution.");
        contact(me, "Marcus Albright", "Endurance coach", "Trailhead Performance", "Running coach", "running,health",
                "Believes most runners overcook easy days. Designed my Berlin sub-3 block around negative splits.");
        contact(me, "Helena Voss", "Sleep neuroscientist", "Meridian Sleep Lab", "Friend & collaborator",
                "neuroscience,sleep", "Studies hippocampal replay during slow-wave sleep. Offered a spot in her overnight study.");
        contact(me, "Kenji Arakawa", "Chess training partner (FM)", null, "Friend", "chess",
                "Weekly blitz. Diagnosed my time-trouble habit: I calculate lines I already 'know' instead of trusting patterns.");

        // ----- Notes -----
        note(me, "Superposition & polysemantic neurons", "interpretability,ml", """
                Networks represent more features than they have dimensions by storing them in nearly-orthogonal \
                directions — superposition. Works because real features are sparse; the cost is interference noise.
                This is compressed sensing in disguise. Sparse autoencoders try to invert it into a dictionary of \
                monosemantic features.
                Open hypothesis: the interference budget behaves like a code with a minimum distance. If so, the \
                network is doing error correction on its own features, and we could read robustness off the geometry. \
                Ask Jonah Park whether a decoder-theory framing makes this falsifiable.""");
        note(me, "Surface codes intuition", "quantum,error-correction", """
                Logical qubit = a pattern spread over a lattice of physical qubits; stabilizer measurements reveal \
                syndromes without collapsing the data. Below a ~1% physical error threshold, increasing code distance \
                d suppresses logical errors exponentially.
                Decoding (minimum-weight perfect matching) is really inference: find the most likely error given the \
                syndrome. That's the part that feels transferable to neural representations.""");
        note(me, "Landauer's principle & the cost of forgetting", "physics,thermodynamics", """
                Erasing one bit dissipates at least kT ln 2 of heat. Computation can be reversible; forgetting cannot.
                So the thermodynamic cost of a mind is in what it throws away. Brains prune synapses during sleep — \
                is sleep partly paying the Landauer bill? Probably poetic rather than literal, but a good hook for the book.""");
        note(me, "Kelly criterion notes", "investing,probability", """
                Bet fraction f* = edge / odds maximises long-run log growth. Full Kelly is brutally volatile; half \
                Kelly gives ~75% of the growth with far less drawdown. Overbetting beyond 2x Kelly guarantees ruin.
                Parallel: choosing a learning rate. Too small wastes time, too large diverges, and the optimum depends \
                on how well you actually know your edge (the curvature).""");
        note(me, "Marathon pacing is a learning-rate schedule", "running,training", """
                Negative splits: start conservative, spend glycogen late. Warm-up miles are warmup steps; the long \
                steady middle is cosine decay; 'the wall' at mile 20 looks exactly like a loss spike from an overheated LR.
                Marcus Albright's rule: the first 10k should feel embarrassingly easy.""");
        note(me, "Deliberate practice protocol for cello", "cello,learning", """
                Tomás Herrera's method: slow practice with a drone for intonation, chunk passages into 4-bar units, \
                interleave instead of blocking, record and review the same day. 45-minute blocks, then stop.
                Current piece: Bach Suite No. 5 prelude — the scordatura makes intonation memory unreliable, so \
                spaced review matters more than volume.""");
        note(me, "Pāṇini as a generative grammar", "sanskrit,linguistics,computation", """
                The Aṣṭādhyāyī: ~4,000 terse sūtras that generate correct Sanskrit, with meta-rules governing which \
                rule wins when two apply. It is the closest ancient artefact to a formal language specification — BNF \
                two millennia early. Priya Venkat calls the conflict-resolution rules 'the scheduler'.
                Curious parallel: feature circuits in transformers also need a precedence mechanism.""");
        note(me, "Gödel, Löb and self-verification", "logic,philosophy,ai-safety", """
                A sufficiently strong system can't prove its own consistency; Löb's theorem makes self-trust even \
                stranger. Practical reading for AI: a model can't certify its own alignment from the inside — \
                verification has to come from an external vantage point. Interpretability is that vantage point, \
                which is why it has to be mechanistic rather than behavioural.""");
        note(me, "Tessellate Lab strategy 2026", "lab,strategy", """
                Three bets: (1) sparse feature circuits at scale, (2) error-correcting representations, (3) \
                compute-cheap evaluations that predict robustness.
                Runway: 18 months. Need two research engineers — Sofia Marin is the lead candidate. Grant renewal with \
                Lena Fischer must make bet (2) legible: one crisp falsifiable prediction, one figure.""");
        note(me, "Chess: pattern libraries vs calculation", "chess,cognition", """
                Masters hold ~50,000 chunks; they calculate less than amateurs think. My blitz losses come from \
                re-calculating positions my pattern memory already solved. Kenji Arakawa's drill: 3-second glance, \
                name the plan, then verify.
                Chunks look a lot like a dictionary of features — a sparse autoencoder of chess positions.""");
        note(me, "Origin of life as an error-threshold problem", "biology,complexity", """
                Eigen's error catastrophe: a replicator's genome length is capped by copying fidelity. Beyond the \
                threshold, information melts. Early life needed error correction before it could grow complex.
                Structurally identical to the quantum threshold theorem — below a fidelity threshold, redundancy wins.""");
        note(me, "Sleep and memory consolidation", "neuroscience,learning", """
                Hippocampal replay during slow-wave sleep transfers episodes into cortex; the synaptic homeostasis \
                hypothesis says sleep downscales synapses so the important ones stand out. Helena Voss's lab sees replay \
                compressed ~20x.
                Practical: practise cello passages right before sleep; review Sanskrit flashcards in the evening.""");
        note(me, "Hofstadter's strange loops", "philosophy,consciousness", """
                The self as a self-referential pattern — a symbol that models the system it lives in. Analogy-making as \
                the core of cognition. Pairs uncomfortably well with Löb: a loop that refers to itself can't fully \
                vouch for itself.""");
        note(me, "Talk draft: Brains, codes and compression", "talks,interpretability", """
                Invited workshop talk, due in October. Arc: (1) superposition is compression, (2) compression under noise \
                demands error correction, (3) evidence that networks discover codes, (4) what that predicts for \
                robustness and interpretability. Closing image: Eigen's error threshold as the universal law of \
                anything that keeps information alive.""");
        note(me, "Weekly review questions", "productivity", """
                What surprised me? What did I avoid? Which bet got new evidence, for or against? What would I do \
                differently if I had to start the week again? Which relationship did I neglect?""");
        note(me, "Ergodicity economics", "economics,probability", """
                Time averages ≠ ensemble averages for multiplicative processes. An individual lives one trajectory, so \
                expected value is the wrong objective — growth rate is. This is the deep justification for Kelly and \
                for never risking ruin, even for a positive-EV bet.""");

        // ----- Memories -----
        memory(me, "Anand Rao's advice: work on the problem you can't stop thinking about", "mentor,career", true, """
                Said in his office in 2014 when I was choosing between a safe thesis and the weird one. 'Taste is \
                noticing which problem keeps you up. Follow that one; competence catches up.'""");
        memory(me, "Grandmother's cello", "family,cello", true, """
                A 1920s French cello from Mirecourt. She played it through the war. The wolf tone on the F is part \
                of its personality now.""");
        memory(me, "The night surface codes clicked", "quantum,error-correction", false, """
                Whiteboard session with Jonah Park until 2am. Realised decoding is just Bayesian inference over error \
                chains. Felt like seeing the same shape in two unrelated rooms.""");
        memory(me, "First 2200 FIDE rating — Reykjavik Open", "chess", false, """
                Won the last round with a queen sacrifice I found by pattern, not calculation. Still my favourite game.""");
        memory(me, "Western States 100 finish — 27h40m", "running,health", false, """
                Went out too fast at Robinson Flat and paid for it at mile 62. Lesson burned in: patience early is \
                speed late.""");
        memory(me, "Dad's rule: never borrow to invest", "family,investing", true, """
                He lost the house in 1998 on leverage. The only time I saw him cry. Kelly says the same thing in maths.""");
        memory(me, "Varanasi — why I started Sanskrit", "sanskrit,travel", false, """
                Dawn on the ghats, hearing Vedic chanting with pitch accents preserved for three thousand years — an \
                oral error-correcting code. Signed up for lessons the week I got home.""");
        memory(me, "Burnout in 2021 — what actually helped", "health", false, """
                Not vacations. What helped: 8 hours of sleep as non-negotiable, cutting recurring meetings by half, \
                long slow runs with no watch, and playing cello badly with no goal.""");
        memory(me, "Lena Fischer: grants reward legibility, not ambition", "lab,grants", false, """
                Coffee after the review panel. 'Your ideas are fine. Your figure one is unreadable.' Rewrote the \
                proposal around a single falsifiable prediction and got funded.""");
        memory(me, "Noor's wedding — Lisbon, next June", "family,travel", true, """
                Noor Calloway asked me to play the Sarabande from Bach's fifth suite during the ceremony.""");
        memory(me, "Hofstadter lecture Q&A", "philosophy,consciousness", false, """
                Asked whether analogy could be formalised. His answer: 'If you formalise it, you've made a new analogy.'""");
        memory(me, "Passport number & renewal", "admin", true, """
                Expires in March. Renewal takes ~8 weeks; do it before booking Lisbon.""");

        // ----- Bookmarks -----
        article(me, "Toy Models of Superposition", "https://transformer-circuits.pub/2022/toy_model/index.html",
                "Anthropic", "Interpretability", "interpretability,ml", true,
                "The paper that made superposition concrete. Phase diagrams of when features get their own dimension.");
        article(me, "Towards Monosemanticity", "https://transformer-circuits.pub/2023/monosemantic-features/index.html",
                "Anthropic", "Interpretability", "interpretability,ml", true,
                "Sparse autoencoders pulling interpretable features out of a one-layer transformer.");
        article(me, "Scaling Monosemanticity", "https://transformer-circuits.pub/2024/scaling-monosemanticity/index.html",
                "Anthropic", "Interpretability", "interpretability,ml", false,
                "Dictionary learning on a production-scale model; features are multilingual and multimodal.");
        article(me, "Surface codes: Towards practical large-scale quantum computation", "https://arxiv.org/abs/1208.0928",
                "arXiv", "Quantum", "quantum,error-correction", true, "The canonical surface code review. Threshold, lattice surgery, overhead.");
        article(me, "Attention Is All You Need", "https://arxiv.org/abs/1706.03762", "arXiv", "Machine Learning", "ml", false,
                "Re-read for the talk: attention as content-addressable memory.");
        article(me, "Grokking: Generalization Beyond Overfitting on Small Algorithmic Datasets", "https://arxiv.org/abs/2201.02177",
                "arXiv", "Machine Learning", "ml,training", false, "Late generalisation after memorisation — phase transitions in learning.");
        article(me, "A Mathematical Theory of Communication", "https://doi.org/10.1002/j.1538-7305.1948.tb01338.x",
                "Bell System Technical Journal", "Information Theory", "information-theory", true,
                "Shannon 1948. Channel capacity; the noisy-channel coding theorem is the ancestor of every threshold result.");
        article(me, "Irreversibility and Heat Generation in the Computing Process", "https://doi.org/10.1147/rd.53.0183",
                "IBM Journal", "Physics", "physics,thermodynamics", false, "Landauer 1961. Erasure costs heat.");
        article(me, "A New Interpretation of Information Rate", "https://doi.org/10.1002/j.1538-7305.1956.tb03809.x",
                "Bell System Technical Journal", "Probability", "investing,probability", false,
                "Kelly 1956 — the betting fraction derived from Shannon's information rate.");
        article(me, "The ergodicity problem in economics", "https://doi.org/10.1038/s41567-019-0732-0",
                "Nature Physics", "Economics", "economics,probability", false, "Peters 2019. Time averages vs ensemble averages.");
        article(me, "The Role of Deliberate Practice in the Acquisition of Expert Performance",
                "https://doi.org/10.1037/0033-295X.100.3.363", "Psychological Review", "Learning", "learning,cello", false,
                "Ericsson 1993. Expertise is built by effortful, feedback-rich practice, not hours alone.");
        article(me, "Sleep and the Price of Plasticity", "https://doi.org/10.1016/j.neuron.2013.12.025", "Neuron",
                "Neuroscience", "neuroscience,sleep", false, "Tononi & Cirelli — synaptic homeostasis hypothesis.");
        article(me, "Selforganization of Matter and the Evolution of Biological Macromolecules",
                "https://doi.org/10.1007/BF00623322", "Naturwissenschaften", "Biology", "biology,complexity", false,
                "Eigen 1971 — the error threshold.");

        // ----- Goals -----
        goal(me, "Publish the error-correcting representations paper", "Research", 35, Goal.Status.ACTIVE, today.plusMonths(5),
                "Show that feature geometry in superposition predicts robustness to activation noise, like code distance.");
        goal(me, "Grow Tessellate Lab to six researchers with 24 months runway", "Lab", 40, Goal.Status.ACTIVE, today.plusMonths(10),
                "Two research engineers this year; renew the Open Horizons grant; one new funder.");
        goal(me, "Perform Bach Cello Suite No. 5 at Noor's wedding", "Music", 60, Goal.Status.ACTIVE, today.plusMonths(9),
                "Prelude and Sarabande, memorised, in scordatura, under pressure.");
        goal(me, "Run a sub-3:00 marathon in Berlin", "Health", 50, Goal.Status.ACTIVE, today.plusMonths(12),
                "Negative-split strategy; 70-mile peak weeks; protect sleep.");
        goal(me, "Read the Bhagavad Gītā in Sanskrit without a crib", "Languages", 25, Goal.Status.ACTIVE, today.plusMonths(14),
                "Grammar through Pāṇini, vocabulary through spaced repetition.");
        goal(me, "Write 'The Physics of Forgetting'", "Writing", 10, Goal.Status.ACTIVE, today.plusMonths(20),
                "Popular book: Landauer, error thresholds, sleep, and why minds must forget to think.");
        goal(me, "Build a Kelly-sized portfolio process", "Finance", 70, Goal.Status.ACTIVE, today.plusMonths(3),
                "Half-Kelly sizing from explicit edge estimates; no leverage, ever.");
        goal(me, "Reach 2300 FIDE", "Chess", 20, Goal.Status.PAUSED, today.plusMonths(18),
                "Paused while the lab needs me; resume after the grant.");

        // ----- To-dos -----
        todo(me, "Email Jonah Park about the decoder ↔ sparse autoencoder analogy", Todo.Priority.HIGH, Todo.Status.TODO, today.plusDays(2),
                "Ask: is SAE dictionary learning equivalent to decoding a code whose codewords are features?");
        todo(me, "Finish slides for 'Brains, codes and compression'", Todo.Priority.HIGH, Todo.Status.IN_PROGRESS, today.plusDays(5),
                "Need the error-threshold figure and the superposition phase diagram.");
        todo(me, "Submit grant renewal to Lena Fischer", Todo.Priority.HIGH, Todo.Status.TODO, today.plusDays(9),
                "One falsifiable prediction, one readable figure.");
        todo(me, "Interview Sofia Marin", Todo.Priority.HIGH, Todo.Status.TODO, today.plusDays(3),
                "Probe: tooling for feature visualisation; how she'd profile an SAE training run.");
        todo(me, "Record the Suite 5 prelude and review intonation", Todo.Priority.MEDIUM, Todo.Status.TODO, today.plusDays(1),
                "Use the drone; mark every bar that drifts.");
        todo(me, "Tempo run: 10 miles at marathon pace", Todo.Priority.MEDIUM, Todo.Status.TODO, today,
                "Hold 6:50/mi; first two miles easy.");
        todo(me, "Replicate toy superposition with 5 features in 2 dimensions", Todo.Priority.MEDIUM, Todo.Status.TODO, today.plusDays(4),
                "Measure minimum angular distance between feature directions as sparsity varies.");
        todo(me, "Pāṇini sūtras 1.1.1–1.1.20 with commentary", Todo.Priority.LOW, Todo.Status.TODO, today.plusDays(6),
                "Prepare questions for Priya Venkat about rule precedence.");
        todo(me, "Rebalance portfolio with half-Kelly sizing", Todo.Priority.MEDIUM, Todo.Status.TODO, today.plusDays(12),
                "Re-estimate edges honestly; shrink toward zero.");
        todo(me, "Analyse last 50 blitz games for time-trouble patterns", Todo.Priority.LOW, Todo.Status.TODO, today.plusDays(14), null);
        todo(me, "Renew passport", Todo.Priority.MEDIUM, Todo.Status.TODO, today.plusDays(21), "Before booking Lisbon.");
        todo(me, "Book Lisbon flights for Noor's wedding", Todo.Priority.MEDIUM, Todo.Status.TODO, today.plusDays(45), null);
        todo(me, "Draft chapter 1 of The Physics of Forgetting", Todo.Priority.LOW, Todo.Status.TODO, today.plusDays(60),
                "Open with Landauer and a burning hard drive.");
        todo(me, "Join Helena Voss's overnight sleep study", Todo.Priority.LOW, Todo.Status.TODO, today.plusDays(20), null);
        todo(me, "Read Eigen 1971 closely — derive the error threshold", Todo.Priority.LOW, Todo.Status.DONE, today.minusDays(10), null);

        // ----- What her brain knows about her -----
        for (String[] fact : new String[][]{
                {"IDENTITY", "My name is Iris Calloway; most people call me Iris"},
                {"WORK", "I'm a theoretical physicist turned AI researcher, and I run Tessellate Lab"},
                {"WORK", "My lab's three bets are sparse feature circuits, error-correcting representations and cheap robustness evals"},
                {"FAMILY", "My sister Noor is an architect and is getting married in Lisbon next June"},
                {"FAMILY", "My grandmother's 1920s Mirecourt cello is now mine"},
                {"PREFERENCE", "I play cello, run marathons, study Sanskrit and play blitz chess"},
                {"VALUES", "Work on the problem you can't stop thinking about — my advisor Anand Rao's advice"},
                {"ROUTINE", "Eight hours of sleep is non-negotiable since my 2021 burnout"}}) {
            self.remember(me.getId(), fact[0], fact[1], "MANUAL");
        }

        // Build the brain, then give it a lived-in history before its first sleep.
        ingest.startBackfill(me.getId(), () -> {
            giveHistory(me.getId());
            focusOn(me.getId(), List.of("Finish slides for 'Brains, codes and compression'",
                    "Superposition & polysemantic neurons", "Surface codes intuition",
                    "Email Jonah Park about the decoder ↔ sparse autoencoder analogy"));
        });
        log.info("Created demo user '{}' — Second Brain is forming in the background", USERNAME);
    }

    /** Old memories get old recall dates, so some are fading; recent work looks recently touched. */
    private void giveHistory(Long ownerId) {
        Map<String, Integer> daysAgo = Map.of(
                "First 2200 FIDE rating — Reykjavik Open", 140,
                "Western States 100 finish — 27h40m", 95,
                "Hofstadter lecture Q&A", 80,
                "Varanasi — why I started Sanskrit", 70,
                "Anand Rao's advice: work on the problem you can't stop thinking about", 55,
                "Chess: pattern libraries vs calculation", 60,
                "Origin of life as an error-threshold problem", 48);
        Instant now = Instant.now();
        for (Thought t : thoughts.findByOwnerId(ownerId)) {
            Integer old = daysAgo.get(t.getTitle());
            long seed = t.getId() * 2654435761L;
            if (old != null) {
                t.setLastRecalledAt(now.minus(Duration.ofDays(old)));
                t.setStrength(0.62);
                t.setStability(12);
                t.setRecallCount(4);
            } else {
                t.setLastRecalledAt(now.minus(Duration.ofHours(Math.floorMod(seed, 24 * 6))));
                t.setRecallCount(1 + (int) Math.floorMod(seed >> 8, 6));
                t.setStability(7 + Math.floorMod(seed >> 16, 12));
            }
            thoughts.save(t);
        }
    }

    private void focusOn(Long ownerId, List<String> titles) {
        for (Thought t : thoughts.findByOwnerId(ownerId)) {
            if (titles.contains(t.getTitle())) activation.activate(ownerId, t.getId(), 1.0, ActivationEngine.Cause.USER);
        }
    }

    private void note(User owner, String title, String tags, String content) {
        Note n = new Note();
        n.setOwner(owner);
        n.setTitle(title);
        n.setTags(tags);
        n.setContent(content.strip());
        notes.save(n);
    }

    private void memory(User owner, String title, String tags, boolean pinned, String content) {
        MemoryItem m = new MemoryItem();
        m.setOwner(owner);
        m.setTitle(title);
        m.setTags(tags);
        m.setPinned(pinned);
        m.setContent(content.strip());
        memories.save(m);
    }

    private void article(User owner, String title, String url, String source, String category, String tags,
                         boolean favorite, String notesText) {
        Article a = new Article();
        a.setOwner(owner);
        a.setTitle(title);
        a.setUrl(url);
        a.setSource(source);
        a.setCategory(category);
        a.setTags(tags);
        a.setFavorite(favorite);
        a.setNotes(notesText);
        a.setReadDate(LocalDate.now().minusDays(Math.floorMod(title.hashCode(), 200)));
        articles.save(a);
    }

    private void goal(User owner, String title, String category, int progress, Goal.Status status, LocalDate target,
                      String description) {
        Goal g = new Goal();
        g.setOwner(owner);
        g.setTitle(title);
        g.setCategory(category);
        g.setProgress(progress);
        g.setStatus(status);
        g.setTargetDate(target);
        g.setDescription(description);
        goals.save(g);
    }

    private void todo(User owner, String title, Todo.Priority priority, Todo.Status status, LocalDate target, String description) {
        Todo t = new Todo();
        t.setOwner(owner);
        t.setTitle(title);
        t.setPriority(priority);
        t.setStatus(status);
        t.setTargetDate(target);
        t.setDescription(description);
        t.setHorizon(target.isAfter(LocalDate.now().plusDays(30)) ? Todo.Horizon.LONG_TERM : Todo.Horizon.SHORT_TERM);
        if (status == Todo.Status.DONE) t.setCompletedAt(Instant.now().minus(Duration.ofDays(10)));
        todos.save(t);
    }

    private void contact(User owner, String name, String role, String company, String relationship, String tags, String notesText) {
        Contact c = new Contact();
        c.setOwner(owner);
        c.setName(name);
        c.setRole(role);
        c.setCompany(company);
        c.setRelationship(relationship);
        c.setTags(tags);
        c.setNotes(notesText);
        contacts.save(c);
    }
}
