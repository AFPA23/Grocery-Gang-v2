/* ===========================================================
   GROCERY GANG 2.0
   Self-learning grocery shopping companion
   =========================================================== */

(() => {
    'use strict';

    const CONFIG = window.GROCERY_CONFIG;

    const SETTINGS = {
        maxAccuracy: 25,
        maxPositionAge: 12000,
        nearbyMeters: 15,
        maxSessionHours: 3,

        locationHalfLifeDays: 90,
        maxLocationSamples: 40,
        learningTripLimit: 150,

        relationshipSeconds: 90,
        relationshipSteps: 4,
        outlierMeters: 15,

        calibrationTargetSamples: 8,
        calibrationMinimumSamples: 3,
        calibrationMinDuration: 8000,
        calibrationMaxDuration: 25000,
        calibrationMaxAccuracy: 25,
        calibrationHistoryLimit: 10,

        boundaryGraceMeters: 5,
        boundaryRejectMeters: 15
    };

    const DAY = 86400000;
    const RAD = Math.PI / 180;

    const $ = id => document.getElementById(id);

    const PREFIX = 'groceryGangV2:';

    const LEARNING_CLOUD = Boolean(
        CONFIG.firebaseLearningSync &&
        CONFIG.requireAuthentication
    );

    /* =======================================================
       GENERAL HELPERS
       ======================================================= */

    function uid() {
        if (window.crypto?.randomUUID) {
            return crypto.randomUUID();
        }

        return Date.now().toString(36) +
            Math.random().toString(36).slice(2);
    }

    function read(key, fallback) {
        try {
            const raw = localStorage.getItem(key);

            return raw === null
                ? fallback
                : JSON.parse(raw);

        } catch (error) {
            console.warn('Storage read failed:', error);
            return fallback;
        }
    }

    let storageWarning = false;

    function save(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;

        } catch (error) {
            console.error('Storage write failed:', error);

            if (!storageWarning) {
                storageWarning = true;

                alert(
                    'Grocery Gang could not save local data. ' +
                    'Please check available storage.'
                );
            }

            return false;
        }
    }

    function el(tag, className = '', text) {
        const node = document.createElement(tag);

        if (className) node.className = className;

        if (text !== undefined) {
            node.textContent = text;
        }

        return node;
    }

    function btn(text, handler, className = 'btn secondary') {
        const node = el('button', className, text);

        node.type = 'button';
        node.onclick = handler;

        return node;
    }

    function stat(value, label) {
        const node = el('div', 'stat');

        node.append(
            el('strong', '', value),
            el('span', '', label)
        );

        return node;
    }

    let toastTimer;

    function toast(message) {
        const node = $('toast');

        clearTimeout(toastTimer);

        node.textContent = message;
        node.classList.add('show');

        toastTimer = setTimeout(() => {
            node.classList.remove('show');
        }, 3000);
    }

    function report(message = '', error = false) {
        $('connection-status').textContent = message;

        $('connection-status').classList.toggle(
            'error',
            error
        );
    }

    function notify(message) {
        const url = CONFIG.ntfyUrl;

        if (!url || url.includes('your-topic-name')) return;

        fetch(url, {
            method: 'POST',
            body: message
        }).catch(error => {
            console.warn('Notification failed:', error);
        });
    }

    function median(values) {
        if (!values.length) return 0;

        const sorted = [...values].sort((a, b) => a - b);

        const middle = Math.floor(sorted.length / 2);

        return sorted.length % 2
            ? sorted[middle]
            : (sorted[middle - 1] + sorted[middle]) / 2;
    }

    function clamp(number, min, max) {
        return Math.max(min, Math.min(max, number));
    }

    function cleanName(name) {
        return String(name || '')
            .replace(/\s*\([^)]*\)/g, '')
            .trim()
            .toLowerCase();
    }

    function normalize(name) {
        return String(name || '')
            .toLowerCase()
            .replace(/\s*\(\s*\d+\s*\)/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/\bblueberry\b/g, 'blueberries')
            .replace(/\bstrawberry\b/g, 'strawberries')
            .replace(/\braspberry\b/g, 'raspberries')
            .replace(/\bblackberry\b/g, 'blackberries')
            .replace(/\bbanana\b/g, 'bananas')
            .replace(/\bavocado\b/g, 'avocados');
    }

    function dateLabel(timestamp) {
        return new Date(timestamp).toLocaleDateString(
            undefined,
            {
                month: 'short',
                day: 'numeric',
                year: 'numeric'
            }
        );
    }

    function timeLabel(timestamp) {
        return new Date(timestamp).toLocaleTimeString(
            undefined,
            {
                hour: 'numeric',
                minute: '2-digit'
            }
        );
    }

    const deviceId = read(PREFIX + 'deviceId', null) || uid();

    save(PREFIX + 'deviceId', deviceId);

    /* =======================================================
       CATEGORIES

       The existing category IDs are preserved.

       Physical map positions are no longer defined here.
       ======================================================= */

    const CATEGORY_DATA = [

        [
            'milk', 'Milk', '#00bcd4',
            'milk|soy milk|almond milk|oat milk|chocolate milk|' +
            'lactose free milk|evaporated milk|condensed milk'
        ],

        [
            'cream_cheese', 'Cream Cheese', '#4dd0e1',
            'cream cheese|neufchatel'
        ],

        [
            'eggs_cheese', 'Eggs & Cheese', '#d6a700',
            'egg|eggs|cheddar|mozzarella|swiss|provolone|' +
            'american cheese|cheese slice|cheese slices|' +
            'shredded cheese|cheese block|cheese stick|' +
            'string cheese|colby jack|pepper jack|' +
            'monterey jack|muenster|havarti|gouda'
        ],

        [
            'frozen_waffles_pbj',
            'Frozen Waffles + PBJ',
            '#8d6e63',

            'frozen waffle|frozen waffles|waffle|waffles|' +
            'pancake|pancake mix|french toast|peanut butter|' +
            'jam|jelly|nutella|fluff|marshmallow fluff|' +
            'honey|syrup|maple syrup|pb&j|pbj'
        ],

        [
            'frozen_foods', 'Frozen Foods', '#429bdc',

            'frozen entree|frozen entrée|frozen pot pie|' +
            'frozen mac|frozen lasagna|frozen comfort food|' +
            'frozen meal|frozen dinner|frozen tv dinner|' +
            'frozen fish stick|frozen corndog|' +
            'frozen corn dog|frozen snack'
        ],

        [
            'frozen_veggie', 'Frozen Veggies', '#43a047',

            'frozen vegetable|frozen vegetables|' +
            'frozen veggie|frozen vegetarian|' +
            'frozen broccoli|frozen spinach|' +
            'frozen mixed vegetable|frozen peas|' +
            'frozen corn|veggie burger|veggie patty|' +
            'veggie nugget|meatless|plant based frozen'
        ],

        [
            'frozen_pizza', 'Frozen Pizza', '#e53935',

            'frozen pizza|pizza rolls|pizza bites|' +
            'pizza bagel|pocket pizza|microwave pizza'
        ],

        [
            'hair_body', 'Hair/Body', '#8d6e63',

            'shampoo|conditioner|soap|body wash|lotion|' +
            'deodorant|hair|body|shampoos'
        ],

        [
            'stinky', 'Stinky', '#999999',

            'cheese|olives|pickles|fermented|stinky|' +
            'smelly|garlic|onion'
        ],

        [
            'baby_food', 'Baby Food', '#45a7cf',

            'baby food|baby|infant|formula|baby wipes|' +
            'diapers|pacifier|yogurt pouch|yogurt pouches|' +
            'drinkable yogurt|yogurt tube|yogurt tubes|' +
            'go-gurt|baby yogurt|kids yogurt'
        ],

        [
            'frozen', 'Frozen', '#2196f3',

            'frozen fruit|frozen fruits|' +
            'frozen chicken nuggets|frozen fries|' +
            'frozen burrito|frozen berry|frozen|' +
            'frozen blueberries|frozen strawberries'
        ],

        [
            'dessert', 'Dessert', '#e91e63',

            'ice cream|popsicle|popsicles|frozen yogurt|' +
            'sherbet|sorbet|gelato|frozen cake|frozen pie|' +
            'ice cream cake|ice cream sandwich|' +
            'ice cream bar|pudding|gelatin|jello'
        ],

        [
            'bread', 'Bread', '#8d6e63',

            'bread|tortilla|pita|naan|roll|bun|rye bread|' +
            'wheat bread|white bread|pumpernickel|' +
            'baguette|croissant|bagel|english muffin|' +
            'ciabatta|focaccia|sourdough|loaf'
        ],

        [
            'orange_juice', 'Orange Juice', '#ef8b00',

            'orange juice|oj'
        ],

        [
            'dental', 'Dental', '#3978b9',

            'toothbrush|toothpaste|floss|mouthwash|' +
            'dental|tooth'
        ],

        [
            'tubby_yogurt', 'Tubby Yogurt', '#269ac9',

            'yogurt|yogurt tub|yogurt tubs|greek yogurt|' +
            'plain yogurt|vanilla yogurt|large yogurt'
        ],

        [
            'bars', 'Bars', '#a1887f',

            'granola bar|protein bar|breakfast bar|' +
            'nutrigrain|nature valley|clif bar|' +
            'kind bar|granola|bar'
        ],

        [
            'wheaties', 'Wheaties', '#ee9200',

            'wheaties|shredded wheat|wheat cereal|' +
            'raisin bran|bran flakes|grape nuts|' +
            'cream of wheat|oatmeal|cereal'
        ],

        [
            'cheerios_foofy', 'Cheerios & Foofy', '#e57373',

            'cheerios|fruit loops|froot loops|' +
            'frosted flakes|cocoa puffs|cinnamon toast crunch|' +
            'lucky charms|puff cereal|fruity cereal|' +
            'sugar cereal|rice krispies|corn flakes'
        ],

        [
            'meatz', 'MEATZ', '#d32f2f',

            'chicken|beef|pork|steak|ground beef|' +
            'ground turkey|bacon|sausage|ham|turkey|' +
            'lamb|ribs|brisket|roast|meat|salmon|' +
            'tuna|shrimp|fish|seafood|crab|lobster|' +
            'scallops|tilapia|cod|catfish|hot dog|' +
            'hot dogs|pepperoni|salami|prosciutto|' +
            'deli meat|chicken breast|chicken thigh|' +
            'chicken wings|chicken wing'
        ],

        [
            'canned_beans', 'Canned Beans', '#78909c',

            'canned bean|canned beans|black bean|' +
            'black beans|kidney bean|kidney beans|' +
            'pinto bean|pinto beans|chickpea|chickpeas|' +
            'garbanzo|lentil|lentils|refried bean|refried beans'
        ],

        [
            'dry_pasta', 'Dry Pasta', '#5366b1',

            'spaghetti|penne|rigatoni|fettuccine|' +
            'linguine|angel hair|pasta|noodle|noodles|' +
            'elbow macaroni|rotini|farfalle|orzo|' +
            'ditalini|stelline|lasagna noodle|lasagna noodles'
        ],

        [
            'kid_pasta', 'Kid Pasta', '#ee9d43',

            'mac and cheese|spaghetti-os|spaghettios|' +
            'kid pasta|dino shapes|princess pasta|easy mac'
        ],

        [
            'canned_veggies', 'Canned Veggies', '#ed8161',

            'canned vegetable|canned vegetables|' +
            'canned corn|canned peas|canned green bean|' +
            'canned green beans|canned carrot|' +
            'canned carrots|canned mushroom|' +
            'canned mushrooms|canned spinach|' +
            'canned mixed vegetable|canned mixed vegetables'
        ],

        [
            'foreign_things', 'Foreign', '#b76dc6',

            'soy sauce|teriyaki|sriracha|curry|kimchi|' +
            'sushi|wasabi|hoisin|fish sauce|coconut milk|' +
            'chickpea|naan|pita|tahini|hummus|falafel|' +
            'tortilla|salsa|taco|enchilada|quesadilla'
        ],

        [
            'nice_cheeses', 'Nice Cheeses', '#e91e63',

            'parmesan|asiago|ricotta|provolone|gouda|' +
            'brie|camembert|pecorino|manchego|fontina|' +
            'gruyere|havarti|mascarpone|burrata|' +
            'fresh mozzarella|mozzarella ball'
        ],

        [
            'tortellini_pesto', 'Tortellini & Pesto', '#52a755',

            'tortellini|pesto|ravioli|manicotti|' +
            'cannelloni|gnocchi|agnolotti'
        ],

        [
            'tofu_juices', 'Tofu & Juices', '#65ad69',

            'tofu|tempeh|seitan|veggie burger|plant based|' +
            'apple juice|grape juice|cranberry juice|' +
            'grapefruit juice|grapefruit|vegetable juice|' +
            'tomato juice|juice|lemonade|iced tea'
        ],

        [
            'produce', 'Produce', '#4caf50',

            'apple|banana|lettuce|tomato|onion|potato|' +
            'carrot|broccoli|spinach|kale|celery|' +
            'cucumber|avocado|garlic|ginger|lemon|lime|' +
            'orange|grapes|strawberry|strawberries|' +
            'blueberry|blueberries|raspberry|raspberries|' +
            'blackberry|blackberries|cilantro|parsley|' +
            'basil|zucchini|squash|cabbage|cauliflower|' +
            'corn|green beans|peas|asparagus|eggplant|' +
            'melon|watermelon|pineapple|mango|peach|' +
            'plum|pear|kiwi|mushroom|sweet potato|' +
            'bell pepper|jalapeno|beet|turnip|parsnip|' +
            'herb|salad|sprouts|brussels sprouts'
        ]
    ];

    const CATEGORIES = CATEGORY_DATA.map(
        ([id, label, color, keywords]) => ({
            id,
            label,
            color,
            keywords: keywords.split('|')
        })
    );

    const OTHER = {
        id: 'other',
        label: 'Other',
        color: '#8b978e'
    };

    const categoryMatchers = [];

    for (const category of CATEGORIES) {
        for (const keyword of category.keywords) {
            const escaped = keyword.replace(
                /[.*+?^${}()|[\]\\]/g,
                '\\$&'
            );

            categoryMatchers.push({
                category,
                keyword,
                regex: new RegExp(
                    '(^|[^a-z0-9])' +
                    escaped +
                    '(?:s|es)?(?=$|[^a-z0-9])',
                    'i'
                )
            });
        }
    }

    categoryMatchers.sort(
        (a, b) => b.keyword.length - a.keyword.length
    );

    function categoryFor(name, overrides = state.categoryOverrides) {
        const key = cleanName(name);

        const override = overrides[key];

        if (override === 'other') return OTHER;

        const assigned = CATEGORIES.find(c => c.id === override);

        if (assigned) return assigned;

        const match = categoryMatchers.find(
            matcher => matcher.regex.test(key)
        );

        return match?.category || OTHER;
    }

    /* =======================================================
       APPLICATION STATE
       ======================================================= */

    function defaultStore() {
        return {
            id: 'stop-and-shop',
            name: 'Stop & Shop',
            direction: 'auto',
            calibration: {}
        };
    }

    function normalizeState(data = {}) {
        return {
            items: Array.isArray(data.items) ? data.items : [],
            trips: Array.isArray(data.trips) ? data.trips : [],

            categoryOverrides: data.categoryOverrides || {},

            categoryOrder: Array.isArray(data.categoryOrder)
                ? data.categoryOrder
                : []
        };
    }

    let state = normalizeState({
        items: read('groceryItems', []),
        trips: read('trips', []),
        categoryOverrides: read('categoryOverrides', {}),
        categoryOrder: read('categoryOrder', [])
    });

    let stores = read(PREFIX + 'stores', [defaultStore()]);

    if (!stores.length) stores = [defaultStore()];

    let storeId = read(
        PREFIX + 'selectedStore',
        stores[0].id
    );

    let learnedTrips = read(PREFIX + 'learningTrips', []);

    let session = read(PREFIX + 'session', null);

    if (session) {
        session.active = false;
        storeId = session.storeId;
    }

    if (!stores.some(s => s.id === storeId)) {
        storeId = stores[0].id;
    }

    let listMode = read(PREFIX + 'listMode', 'categories');

    let currentView = 'list';

    let collapsed = new Set(
        read('collapsedCategories', [])
    );

    let model = new Map();

    let storeTrips = [];

    let geometry = null;

    let sortable = null;

    let transactionBusy = false;

    let firebaseReady = false;

    let db = null;
    let syncDoc = null;
    let learningCollection = null;
    let storeCollection = null;

    let unsubscribeList = null;
    let unsubscribeTrips = null;
    let unsubscribeStores = null;

    let learningSyncMessage = '';

    let mapMode = 'list';

    let selectedKey = null;

    let zoom = 1;
    let panX = 0;
    let panY = 0;

    let hitTargets = [];

    let latestPosition = null;
    let watchId = null;
    let gpsMessage = '';

    let calibrationJob = null;

    const canvas = $('store-map');
    const ctx = canvas.getContext('2d');

    function currentStore() {
        return stores.find(s => s.id === storeId) || stores[0];
    }

    function saveState() {
        save('groceryItems', state.items);
        save('trips', state.trips);
        save('categoryOverrides', state.categoryOverrides);
        save('categoryOrder', state.categoryOrder);
    }

    function saveStores() {
        save(PREFIX + 'stores', stores);
    }

    function saveSession() {
        save(PREFIX + 'session', session);
    }

    function saveLearning() {
        return save(PREFIX + 'learningTrips', learnedTrips);
    }

    /* =======================================================
       FIREBASE
       ======================================================= */

    function disconnectFirebase() {
        if (unsubscribeList) unsubscribeList();
        if (unsubscribeTrips) unsubscribeTrips();
        if (unsubscribeStores) unsubscribeStores();

        unsubscribeList = null;
        unsubscribeTrips = null;
        unsubscribeStores = null;

        firebaseReady = false;
    }

    async function connectFirebase() {
        disconnectFirebase();

        db = firebase.firestore();

        syncDoc = db
            .collection(CONFIG.collection)
            .doc(CONFIG.document);

        learningCollection = syncDoc.collection('learningTrips');

        storeCollection = syncDoc.collection('learningStores');

        report('Connecting to Firebase…');

        try {
            await db.runTransaction(async tx => {
                const snapshot = await tx.get(syncDoc);

                if (!snapshot.exists) {
                    tx.set(syncDoc, state);
                }
            });

            firebaseReady = true;

            unsubscribeList = syncDoc.onSnapshot(
                snapshot => {
                    if (!snapshot.exists) return;

                    if (transactionBusy) return;

                    state = normalizeState(snapshot.data());

                    saveState();
                    renderAll();

                    if (!snapshot.metadata.fromCache) {
                        report('');
                    }
                },

                error => {
                    console.error(error);

                    report(
                        'Firebase list synchronization unavailable.',
                        true
                    );
                }
            );

            const initial = await syncDoc.get();

            if (initial.exists) {
                state = normalizeState(initial.data());
                saveState();
            }

            if (LEARNING_CLOUD) {
                connectLearningCloud();
            }

            report('');

            renderAll();

        } catch (error) {
            firebaseReady = false;

            console.error(error);

            report(
                'Cannot connect to Firebase. ' +
                'Check configuration, connection and permissions.',
                true
            );
        }
    }

    function initializeFirebase() {
        if (
            !window.firebase ||
            CONFIG.firebase.apiKey === 'YOUR_FIREBASE_API_KEY'
        ) {
            report(
                'Restore your Firebase configuration in index.html.',
                true
            );

            return;
        }

        try {
            firebase.initializeApp(CONFIG.firebase);

            if (CONFIG.requireAuthentication) {
                $('app-content').classList.add('hidden');

                firebase.auth().onAuthStateChanged(user => {
                    disconnectFirebase();

                    $('auth-panel').classList.toggle(
                        'hidden',
                        Boolean(user)
                    );

                    $('app-content').classList.toggle(
                        'hidden',
                        !user
                    );

                    $('sign-out').classList.toggle(
                        'hidden',
                        !user
                    );

                    if (user) {
                        connectFirebase();
                    } else {
                        pauseShopping();
                        report('Sign in to access Grocery Gang.');
                    }
                });

            } else {
                connectFirebase();
            }

        } catch (error) {
            console.error(error);
            report('Firebase initialization failed.', true);
        }
    }

    $('auth-form').onsubmit = async event => {
        event.preventDefault();

        try {
            await firebase.auth().signInWithEmailAndPassword(
                $('auth-email').value.trim(),
                $('auth-password').value
            );

            $('auth-password').value = '';
            $('auth-message').textContent = '';

        } catch (error) {
            console.error(error);

            $('auth-message').textContent =
                'Unable to sign in. Check your account details.';
        }
    };

    $('sign-out').onclick = async () => {
        pauseShopping();
        disconnectFirebase();

        await firebase.auth().signOut();
    };

    /*
       Mutations are serialized so a rapid succession of
       checkoffs cannot overtake an earlier transaction.

       The local interface updates optimistically. Firebase
       confirms the authoritative state after each operation.
    */

    let confirmedState = state;

    const pendingOperations = [];

    async function mutate(change, options = {}) {
        if (!firebaseReady) {
            toast('Waiting for Firebase connection.');
            renderAll();
            return false;
        }

        return new Promise(resolve => {
            if (!pendingOperations.length) {
                confirmedState = state;
            }

            pendingOperations.push({
                change,
                options,
                resolve
            });

            state = normalizeState(change(state));

            renderAll();

            processOperations();
        });
    }

    async function processOperations() {
        if (transactionBusy) return;

        transactionBusy = true;

        while (pendingOperations.length) {
            const operation = pendingOperations[0];

            let success = false;

            try {
                const result = await db.runTransaction(
                    async tx => {
                        const snapshot = await tx.get(syncDoc);

                        const previous = normalizeState(
                            snapshot.data()
                        );

                        const next = operation.change(previous);

                        const learningTrip =
                            operation.options.learningTrip;

                        if (learningTrip && LEARNING_CLOUD) {
                            const completedIds = new Set(
                                previous.items
                                    .filter(item => item.completed)
                                    .map(item => item.id)
                            );

                            const events = learningTrip.events.filter(
                                event => completedIds.has(event.itemId)
                            );

                            if (events.length) {
                                tx.set(
                                    learningCollection.doc(
                                        learningTrip.id
                                    ),
                                    {
                                        ...learningTrip,
                                        events
                                    }
                                );
                            }
                        }

                        tx.set(syncDoc, next, { merge: true });

                        return normalizeState(next);
                    }
                );

                confirmedState = result;
                success = true;

                report('');

            } catch (error) {
                console.error('Transaction failed:', error);

                report(
                    'A shopping-list change could not be saved. ' +
                    'Please check your connection.',
                    true
                );

                try {
                    const fresh = await syncDoc.get();

                    if (fresh.exists) {
                        confirmedState = normalizeState(fresh.data());
                    }
                } catch (ignored) {
                    console.warn(ignored);
                }
            }

            pendingOperations.shift();

            state = pendingOperations.reduce(
                (result, pending) =>
                    normalizeState(pending.change(result)),
                confirmedState
            );

            saveState();
            renderAll();

            operation.resolve(success);
        }

        transactionBusy = false;

        try {
            const refreshed = await syncDoc.get();

            if (!transactionBusy && refreshed.exists) {
                state = normalizeState(refreshed.data());

                confirmedState = state;

                saveState();
                renderAll();
            }
        } catch (error) {
            console.warn('Refresh deferred:', error);
        }
    }

    /* =======================================================
       LEARNING CLOUD
       ======================================================= */

    function connectLearningCloud() {
        if (!LEARNING_CLOUD) return;

        learningSyncMessage = 'Connecting learning data…';

        unsubscribeStores = storeCollection.onSnapshot(
            snapshot => {
                snapshot.forEach(doc => {
                    const incoming = doc.data();

                    if (!incoming.id || !incoming.name) return;

                    const index = stores.findIndex(
                        s => s.id === incoming.id
                    );

                    if (index === -1) {
                        stores.push(incoming);
                    } else {
                        stores[index] = incoming;
                    }
                });

                saveStores();

                refreshStoreSelector();
                rebuildLearning();

            },

            error => {
                console.error(error);

                learningSyncMessage =
                    'Store synchronization unavailable';

                renderShoppingStatus();
            }
        );

        unsubscribeTrips = learningCollection.onSnapshot(
            snapshot => {
                const merged = new Map(
                    learnedTrips.map(t => [t.id, t])
                );

                for (const change of snapshot.docChanges()) {
                    const trip = change.doc.data();

                    if (change.type === 'removed' || trip.deleted) {
                        merged.delete(change.doc.id);
                        continue;
                    }

                    if (!Array.isArray(trip.events)) continue;

                    merged.set(change.doc.id, trip);
                }

                learnedTrips = [...merged.values()];

                saveLearning();

                learningSyncMessage = 'Shared learning';

                rebuildLearning();

            },

            error => {
                console.error(error);

                learningSyncMessage =
                    'Learning synchronization unavailable';

                renderShoppingStatus();
            }
        );

        storeCollection.doc('stop-and-shop').get()
            .then(snapshot => {
                const local = stores.find(
                    s => s.id === 'stop-and-shop'
                );

                if (!snapshot.exists && local) {
                    return storeCollection.doc(local.id).set(local);
                }
            })
            .catch(error => console.warn(error));
    }

    async function updateStore(change) {
        const original = currentStore();

        const local = change(original);

        if (!LEARNING_CLOUD) {
            stores = stores.map(store =>
                store.id === local.id ? local : store
            );

            saveStores();

            refreshStoreSelector();
            rebuildLearning();

            return true;
        }

        if (!firebaseReady) {
            toast('Store synchronization is unavailable.');
            return false;
        }

        try {
            const updated = await db.runTransaction(
                async tx => {
                    const ref = storeCollection.doc(original.id);

                    const snapshot = await tx.get(ref);

                    const previous = snapshot.exists
                        ? snapshot.data()
                        : original;

                    const next = change(previous);

                    tx.set(ref, next);

                    return next;
                }
            );

            stores = stores.map(store =>
                store.id === updated.id ? updated : store
            );

            saveStores();

            refreshStoreSelector();
            rebuildLearning();

            return true;

        } catch (error) {
            console.error(error);

            toast('Unable to save store changes.');

            return false;
        }
    }

    $('upload-learning').onclick = async () => {
        if (!LEARNING_CLOUD || !firebaseReady) return;

        if (!confirm(
            'Upload locally saved learning trips, including ' +
            'their location observations, to your shared ' +
            'Firebase database?'
        )) return;

        try {
            const button = $('upload-learning');

            button.disabled = true;

            for (const store of stores) {
                const ref = storeCollection.doc(store.id);

                const existing = await ref.get();

                if (!existing.exists) {
                    await ref.set(store);
                }
            }

            for (const trip of [...learnedTrips]) {
                const ref = learningCollection.doc(trip.id);

                const existing = await ref.get();

                if (!existing.exists) {
                    await ref.set(trip);
                }
            }

            toast('Local learning trips uploaded.');

        } catch (error) {
            console.error(error);

            toast('Upload incomplete. You can retry.');

        } finally {
            $('upload-learning').disabled = false;
        }
    };

    /* =======================================================
       GROCERY LIST
       ======================================================= */

    $('item-name').addEventListener('input', event => {
        const name = event.target.value.trim();

        const container = $('detected-section');

        container.replaceChildren();

        if (name) {
            container.appendChild(
                el('span', '', categoryFor(name).label)
            );
        }
    });

    async function addItem(name) {
        name = name.trim();

        if (!name) return;

        const item = {
            id: uid(),
            name,
            category: categoryFor(name).label,
            completed: false,
            checkedAt: null
        };

        const success = await mutate(previous => ({
            ...previous,
            items: [...previous.items, item]
        }));

        if (success) {
            notify(name + ' added to the list 🛒');
            toast('Item added!');
        }
    }

    $('item-form').onsubmit = event => {
        event.preventDefault();

        if (!firebaseReady) {
            toast('Waiting for Firebase connection.');
            return;
        }

        const input = $('item-name');

        const name = input.value.trim();

        if (!name) return;

        input.value = '';
        $('detected-section').replaceChildren();

        addItem(name);

        input.focus();
    };

    async function editItem(item) {
        const value = prompt('Edit item:', item.name);

        if (!value?.trim()) return;

        const name = value.trim();

        if (name === item.name) return;

        const success = await mutate(previous => ({
            ...previous,

            items: previous.items.map(entry =>
                entry.id === item.id
                    ? {
                        ...entry,
                        name,
                        category: categoryFor(
                            name,
                            previous.categoryOverrides
                        ).label
                    }
                    : entry
            )
        }));

        if (success && session) {
            session.events = session.events.map(event =>
                event.itemId === item.id
                    ? {
                        ...event,
                        name,
                        key: normalize(name),
                        category: categoryFor(name).label
                    }
                    : event
            );

            saveSession();
        }
    }

    async function deleteItem(id) {
        const success = await mutate(previous => ({
            ...previous,
            items: previous.items.filter(item => item.id !== id)
        }));

        if (success && session) {
            session.events = session.events.filter(
                event => event.itemId !== id
            );

            saveSession();
            renderShoppingStatus();
        }
    }

    async function toggleComplete(id) {
        const item = state.items.find(entry => entry.id === id);

        if (!item || !firebaseReady) {
            renderAll();
            return;
        }

        const completed = !item.completed;
        const checkedAt = Date.now();

        const originalSession = session;

        const priorObservation = session?.events.find(
            event => event.itemId === id
        );

        const event = completed && session?.active
            ? {
                itemId: item.id,
                name: item.name,
                key: normalize(item.name),
                category: categoryFor(item.name).label,
                checkedAt,
                location: usablePosition()
            }
            : null;

        if (session) {
            session.events = session.events.filter(
                entry => entry.itemId !== id
            );

            if (event) session.events.push(event);

            saveSession();
        }

        const success = await mutate(previous => ({
            ...previous,

            items: previous.items.map(entry =>
                entry.id === id
                    ? {
                        ...entry,
                        completed,
                        checkedAt: completed ? checkedAt : null
                    }
                    : entry
            )
        }));

        if (!success && originalSession && originalSession === session) {
            const actualItem = state.items.find(
                entry => entry.id === id
            );

            if (!actualItem?.completed) {
                session.events = session.events.filter(
                    entry => entry.itemId !== id
                );

            } else if (
                priorObservation &&
                !session.events.some(entry => entry.itemId === id)
            ) {
                session.events.push(priorObservation);
            }

            saveSession();
        }

        renderShoppingStatus();
        renderMap();
    }

    function showCategoryPicker(item) {
        const dialog = $('category-dialog');
        const container = $('category-options');

        container.replaceChildren();

        for (const category of [...CATEGORIES, OTHER]) {
            const option = btn(
                '',
                async () => {
                    dialog.close();

                    const key = cleanName(item.name);

                    await mutate(previous => ({
                        ...previous,

                        categoryOverrides: {
                            ...previous.categoryOverrides,
                            [key]: category.id
                        },

                        items: previous.items.map(entry =>
                            cleanName(entry.name) === key
                                ? {
                                    ...entry,
                                    category: category.label
                                }
                                : entry
                        )
                    }));
                },
                'category-option'
            );

            const dot = el('span', 'category-dot');
            dot.style.background = category.color;

            option.append(
                dot,
                document.createTextNode(category.label)
            );

            container.appendChild(option);
        }

        dialog.showModal();
    }

    $('close-category-dialog').onclick = () => {
        $('category-dialog').close();
    };

    /* =======================================================
       SHOPPING SESSION AND GPS
       ======================================================= */

    function usablePosition() {
        if (!session?.active || !latestPosition) return null;

        if (
            Date.now() - latestPosition.timestamp >
            SETTINGS.maxPositionAge
        ) return null;

        if (latestPosition.accuracy > SETTINGS.maxAccuracy) {
            return null;
        }

        return { ...latestPosition };
    }

    function startGPS() {
        if (!navigator.geolocation) {
            gpsMessage = 'Location unavailable';
            renderShoppingStatus();
            return;
        }

        if (watchId !== null) return;

        latestPosition = null;
        gpsMessage = 'Finding your position…';

        watchId = navigator.geolocation.watchPosition(
            position => {
                if (!session?.active) return;

                latestPosition = {
                    lat: position.coords.latitude,
                    lng: position.coords.longitude,
                    accuracy: position.coords.accuracy,
                    timestamp: position.timestamp
                };

                gpsMessage = '';

                captureCalibrationReading(latestPosition);

                renderShoppingStatus();

                if (currentView === 'map') {
                    drawMap();
                    renderSuggestions();
                }

                if (
                    currentView === 'list' &&
                    listMode === 'route'
                ) {
                    renderList();
                }
            },

            error => {
                latestPosition = null;

                gpsMessage = error.code === 1
                    ? 'Location denied; learning sequence only'
                    : 'Waiting for GPS; learning sequence only';

                renderShoppingStatus();
            },

            {
                enableHighAccuracy: true,
                maximumAge: 2000,
                timeout: 20000
            }
        );
    }

    function stopGPS() {
        cancelCalibration();

        if (watchId !== null) {
            navigator.geolocation.clearWatch(watchId);
        }

        watchId = null;
        latestPosition = null;
        gpsMessage = '';
    }

    function startShopping() {
        if (!session) {
            session = {
                id: uid(),
                storeId,
                deviceId,
                startedAt: Date.now(),
                events: []
            };
        }

        session.active = true;
        session.resumedAt = Date.now();

        saveSession();

        startGPS();

        renderAll();
    }

    function pauseShopping() {
        if (!session) return;

        session.active = false;

        stopGPS();
        saveSession();

        renderAll();
    }

    $('shopping-toggle').onclick = () => {
        if (session?.active) {
            pauseShopping();
        } else {
            startShopping();
        }
    };

    $('discard-session').onclick = () => {
        if (!confirm(
            'Discard this learning session? ' +
            'Your grocery list will not change.'
        )) return;

        stopGPS();

        session = null;

        saveSession();
        renderAll();
    };

    let completingTrip = false;

    async function completeTrip() {
        if (completingTrip) return;

        if (transactionBusy || pendingOperations.length) {
            toast('Finishing your recent changes. Try again shortly.');
            return;
        }

        const completed = state.items.filter(
            item => item.completed
        );

        if (!completed.length) return;

        const store = currentStore();

        const completedIds = new Set(
            completed.map(item => item.id)
        );

        const tripId = session?.id || uid();
        const finishedAt = Date.now();

        const events = (session?.events || [])
            .filter(event => completedIds.has(event.itemId))
            .map(event => {
                const item = completed.find(
                    entry => entry.id === event.itemId
                );

                return {
                    ...event,
                    name: item.name,
                    key: normalize(item.name),
                    category: categoryFor(item.name).label
                };
            })
            .sort((a, b) => a.checkedAt - b.checkedAt);

        const learningTrip = events.length
            ? {
                id: tripId,
                storeId: store.id,
                deviceId,
                startedAt: session.startedAt,
                finishedAt,
                events
            }
            : null;

        completingTrip = true;

        $('complete-trip-btn').disabled = true;

        if (session) pauseShopping();

        const success = await mutate(
            previous => {
                if (
                    previous.trips.some(trip => trip.id === tripId)
                ) {
                    return previous;
                }

                const purchased = previous.items.filter(
                    item =>
                        item.completed &&
                        completedIds.has(item.id)
                );

                if (!purchased.length) return previous;

                const trip = {
                    id: tripId,
                    date: new Date(finishedAt).toISOString(),
                    storeId: store.id,
                    storeName: store.name,

                    items: purchased.map(item => ({
                        name: item.name,

                        section: categoryFor(
                            item.name,
                            previous.categoryOverrides
                        ).label,

                        checkedAt: item.checkedAt || null
                    }))
                };

                const purchasedIds = new Set(
                    purchased.map(item => item.id)
                );

                return {
                    ...previous,
                    trips: [...previous.trips, trip],

                    items: previous.items.filter(
                        item => !purchasedIds.has(item.id)
                    )
                };
            },

            { learningTrip }
        );

        completingTrip = false;

        $('complete-trip-btn').disabled = false;

        if (!success) {
            toast('Trip not completed. Your session was preserved.');
            return;
        }

        const savedTrip = state.trips.find(
            trip => trip.id === tripId
        );

        if (learningTrip && savedTrip) {
            learnedTrips = [
                learningTrip,
                ...learnedTrips.filter(trip => trip.id !== tripId)
            ];

            saveLearning();
        }

        session = null;

        saveSession();
        stopGPS();

        rebuildLearning();

        if (savedTrip) {
            notify('Grocery trip completed - heading home!🏡');

            toast(
                events.length
                    ? 'Trip completed! Grocery Gang is learning.'
                    : 'Trip completed!'
            );
        }
    }

    $('complete-trip-btn').onclick = completeTrip;

    window.addEventListener('pagehide', () => {
        if (session?.active) {
            session.active = false;
            saveSession();
            stopGPS();
        }
    });

    setInterval(() => {
        if (!session?.active) return;

        if (
            Date.now() - session.resumedAt >
            SETTINGS.maxSessionHours * 3600000
        ) {
            pauseShopping();
            toast('Shopping session automatically paused.');
            return;
        }

        renderShoppingStatus();

        if (currentView === 'map') {
            drawMap();
            renderSuggestions();
        }

    }, 5000);

    /* =======================================================
       STORE MANAGEMENT
       ======================================================= */

    function refreshStoreSelector() {
        const select = $('store-select');

        select.replaceChildren();

        for (const store of stores) {
            const option = el('option', '', store.name);

            option.value = store.id;
            option.selected = store.id === storeId;

            select.appendChild(option);
        }

        select.disabled = Boolean(session);

        $('add-store').disabled = Boolean(session);

        $('route-direction').value =
            currentStore().direction || 'auto';
    }

    $('store-select').onchange = event => {
        if (session) return;

        storeId = event.target.value;

        save(PREFIX + 'selectedStore', storeId);

        $('calibration-detail').replaceChildren();

        resetMap();
        refreshStoreSelector();
        rebuildLearning();
    };

    $('add-store').onclick = async () => {
        if (session) return;

        const name = prompt('Store name:')?.trim();

        if (!name) return;

        const store = {
            id: uid(),
            name,
            direction: 'auto',
            calibration: {}
        };

        if (LEARNING_CLOUD) {
            try {
                await storeCollection.doc(store.id).set(store);
            } catch (error) {
                console.error(error);
                toast('Could not create shared store.');
                return;
            }
        }

        if (!stores.some(entry => entry.id === store.id)) {
            stores.push(store);
        }

        storeId = store.id;

        saveStores();
        save(PREFIX + 'selectedStore', storeId);

        resetMap();

        refreshStoreSelector();
        rebuildLearning();
    };

    $('rename-store').onclick = async () => {
        const name = prompt(
            'Store name:',
            currentStore().name
        )?.trim();

        if (!name) return;

        await updateStore(store => ({
            ...store,
            name
        }));
    };

    $('route-direction').onchange = async event => {
        const direction = event.target.value;

        await updateStore(store => ({
            ...store,
            direction
        }));
    };

    /* =======================================================
       GEOGRAPHIC MATH
       ======================================================= */

    function offset(origin, point) {
        return {
            x:
                (point.lng - origin.lng) *
                111320 *
                Math.cos(origin.lat * RAD),

            y:
                (point.lat - origin.lat) * 111320
        };
    }

    function distance(a, b) {
        if (!a || !b) return Infinity;

        const delta = offset(a, b);

        return Math.hypot(delta.x, delta.y);
    }

    function recency(timestamp) {
        const ageDays = Math.max(
            0,
            (Date.now() - timestamp) / DAY
        );

        return Math.pow(
            0.5,
            ageDays / SETTINGS.locationHalfLifeDays
        );
    }

    function getStoreGeometry() {
        const calibration = currentStore().calibration || {};

        const {
            frontLeft: fl,
            frontRight: fr,
            backLeft: bl,
            backRight: br
        } = calibration;

        if (!fl || !fr || !bl || !br) return null;

        const front = distance(fl, fr);
        const back = distance(bl, br);

        const left = distance(fl, bl);
        const right = distance(fr, br);

        const width = (front + back) / 2;
        const depth = (left + right) / 2;

        const frontVector = offset(fl, fr);
        const backVector = offset(bl, br);

        const leftVector = offset(fl, bl);
        const rightVector = offset(fr, br);

        const horizontal = {
            x: (frontVector.x + backVector.x) / 2,
            y: (frontVector.y + backVector.y) / 2
        };

        const vertical = {
            x: (leftVector.x + rightVector.x) / 2,
            y: (leftVector.y + rightVector.y) / 2
        };

        const horizontalLength = Math.hypot(
            horizontal.x,
            horizontal.y
        );

        const verticalLength = Math.hypot(
            vertical.x,
            vertical.y
        );

        const determinant =
            horizontal.x * vertical.y -
            horizontal.y * vertical.x;

        const shapeError = Math.abs(
            horizontal.x * vertical.x +
            horizontal.y * vertical.y
        ) / Math.max(1, horizontalLength * verticalLength);

        const valid =
            width >= 12 &&
            depth >= 12 &&
            determinant > 0 &&
            horizontalLength > 5 &&
            verticalLength > 5 &&
            shapeError < 0.45 &&
            Math.abs(front - back) / width < 0.45 &&
            Math.abs(left - right) / depth < 0.45;

        const center = {
            lat: (fl.lat + fr.lat + bl.lat + br.lat) / 4,
            lng: (fl.lng + fr.lng + bl.lng + br.lng) / 4
        };

        const xAxis = {
            x: horizontal.x / Math.max(horizontalLength, 0.001),
            y: horizontal.y / Math.max(horizontalLength, 0.001)
        };

        const yAxis = {
            x: -xAxis.y,
            y: xAxis.x
        };

        function local(position) {
            const delta = offset(center, position);

            return {
                x: delta.x * xAxis.x + delta.y * xAxis.y,

                y: delta.x * yAxis.x + delta.y * yAxis.y
            };
        }

        function outsideDistance(position) {
            const point = local(position);

            return Math.hypot(
                Math.max(0, Math.abs(point.x) - width / 2),
                Math.max(0, Math.abs(point.y) - depth / 2)
            );
        }

        return {
            center,
            width,
            depth,
            valid,
            local,
            outsideDistance
        };
    }

    function boundaryWeight(position) {
        if (!position) return 0;

        if (!geometry?.valid) return 1;

        const outside = geometry.outsideDistance(position);

        const allowance = Math.min(
            8,
            position.accuracy * 0.4
        );

        const adjusted = Math.max(
            0,
            outside - allowance
        );

        if (adjusted <= SETTINGS.boundaryGraceMeters) {
            return 1;
        }

        if (adjusted >= SETTINGS.boundaryRejectMeters) {
            return 0;
        }

        return 1 -
            (
                adjusted - SETTINGS.boundaryGraceMeters
            ) /
            (
                SETTINGS.boundaryRejectMeters -
                SETTINGS.boundaryGraceMeters
            );
    }

    /* =======================================================
       SIX-POINT CALIBRATION
       ======================================================= */

    const POINTS = {
        frontLeft: 'Front Left',
        frontRight: 'Front Right',
        backLeft: 'Back Left',
        backRight: 'Back Right',
        entrance: 'Entrance',
        checkout: 'Checkout'
    };

    function calibrationCenter(samples) {
        if (!samples.length) return null;

        const initial = {
            lat: median(samples.map(s => s.lat)),
            lng: median(samples.map(s => s.lng))
        };

        const distances = samples.map(
            sample => distance(initial, sample)
        );

        const cutoff = Math.max(
            5,
            median(distances) * 2.8
        );

        const accepted = samples.length < 4
            ? samples
            : samples.filter(
                sample => distance(initial, sample) <= cutoff
            );

        let total = 0;
        let lat = 0;
        let lng = 0;

        for (const sample of accepted) {
            const accuracy = Math.max(
                3,
                sample.accuracy || 25
            );

            const weight = 1 / (accuracy * accuracy);

            total += weight;

            lat += sample.lat * weight;
            lng += sample.lng * weight;
        }

        if (!total) return null;

        const center = {
            lat: lat / total,
            lng: lng / total,

            accuracy: median(
                accepted.map(sample => sample.accuracy)
            ),

            samples: accepted.length
        };

        center.spread = median(
            accepted.map(sample => distance(center, sample))
        );

        return center;
    }

    function beginCalibration(key, replace = false) {
        if (!session?.active) {
            toast('Start Shopping before calibrating.');
            return;
        }

        if (calibrationJob) return;

        calibrationJob = {
            key,
            replace,
            storeId,
            startedAt: Date.now(),
            samples: [],
            timestamps: new Set(),
            timer: null
        };

        $('calibration-detail').replaceChildren();

        $('calibration-live').classList.remove('hidden');

        $('calibration-live-title').textContent =
            '📍 Calibrating ' + POINTS[key];

        calibrationJob.timer = setInterval(() => {
            const job = calibrationJob;

            if (!job) return;

            const elapsed = Date.now() - job.startedAt;

            updateCalibrationProgress();

            if (
                (
                    elapsed >= SETTINGS.calibrationMinDuration &&
                    job.samples.length >=
                        SETTINGS.calibrationTargetSamples
                ) ||
                elapsed >= SETTINGS.calibrationMaxDuration
            ) {
                finishCalibration();
            }
        }, 250);

        updateCalibrationProgress();
        renderCalibration();
    }

    function captureCalibrationReading(position) {
        const job = calibrationJob;

        if (!job || job.storeId !== storeId) return;

        if (position.timestamp < job.startedAt) return;

        if (
            position.accuracy >
            SETTINGS.calibrationMaxAccuracy
        ) return;

        if (job.timestamps.has(position.timestamp)) return;

        job.timestamps.add(position.timestamp);

        job.samples.push({ ...position });

        updateCalibrationProgress();
    }

    function updateCalibrationProgress() {
        const job = calibrationJob;

        if (!job) return;

        const elapsed = Date.now() - job.startedAt;

        const sampleFraction =
            job.samples.length /
            SETTINGS.calibrationTargetSamples;

        const durationFraction =
            elapsed / SETTINGS.calibrationMinDuration;

        const timeoutFraction =
            elapsed / SETTINGS.calibrationMaxDuration;

        const progress = clamp(
            Math.max(
                Math.min(sampleFraction, durationFraction),
                timeoutFraction
            ),
            0,
            1
        );

        $('calibration-live-progress').style.width =
            progress * 100 + '%';

        const remaining = Math.max(
            0,
            Math.ceil(
                (
                    SETTINGS.calibrationMaxDuration - elapsed
                ) / 1000
            )
        );

        const accuracy = job.samples.length
            ? ' · ±' + median(
                job.samples.map(s => s.accuracy)
            ).toFixed(1) + 'm'
            : '';

        $('calibration-live-status').textContent =
            job.samples.length +
            ' fresh readings' +
            accuracy +
            ' · Up to ' + remaining +
            ' seconds remaining. Please stay nearby.';
    }

    function cancelCalibration() {
        if (!calibrationJob) return;

        clearInterval(calibrationJob.timer);

        calibrationJob = null;

        $('calibration-live').classList.add('hidden');

        renderCalibration();
    }

    async function finishCalibration() {
        if (!calibrationJob) return;

        const job = calibrationJob;

        cancelCalibration();

        if (job.storeId !== storeId) return;

        if (!job.samples.length) {
            toast('No usable GPS readings. Please try again.');
            return;
        }

        if (
            job.samples.length <
            SETTINGS.calibrationMinimumSamples
        ) {
            if (!confirm(
                'Only ' + job.samples.length +
                ' GPS readings were collected. ' +
                'Save a preliminary calibration?'
            )) return;
        }

        const estimate = calibrationCenter(job.samples);

        if (!estimate) return;

        const observation = {
            id: uid(),
            lat: estimate.lat,
            lng: estimate.lng,
            accuracy: estimate.accuracy,
            spread: estimate.spread,
            sampleCount: estimate.samples,
            recordedAt: Date.now()
        };

        const success = await updateStore(store => {
            const calibration = {
                ...(store.calibration || {})
            };

            const existing = calibration[job.key];

            const history = job.replace
                ? []
                : [...(existing?.history || [])];

            if (!history.some(entry => entry.id === observation.id)) {
                history.push(observation);
            }

            const retained = history.slice(
                -SETTINGS.calibrationHistoryLimit
            );

            const combined = calibrationCenter(retained);

            calibration[job.key] = {
                lat: combined.lat,
                lng: combined.lng,
                accuracy: combined.accuracy,
                spread: combined.spread,
                history: retained,
                updatedAt: observation.recordedAt
            };

            return {
                ...store,
                calibration
            };
        });

        if (success) {
            resetMap();
            drawMap();

            showCalibrationPoint(job.key);

            toast(POINTS[job.key] + ' calibrated.');
        }
    }

    function showCalibrationPoint(key) {
        if (calibrationJob) return;

        const point = currentStore().calibration?.[key];

        if (!point) {
            beginCalibration(key);
            return;
        }

        const container = $('calibration-detail');

        container.replaceChildren();

        const detail = el('div', 'detail-box');

        const history = point.history || [];

        const readings = history.reduce(
            (sum, record) => sum + record.sampleCount,
            0
        );

        detail.append(
            el('strong', '', POINTS[key]),

            el(
                'div',
                '',
                history.length + ' calibration sessions'
            ),

            el('div', '', readings + ' accepted readings'),

            el(
                'div',
                'muted',
                'Typical reported accuracy: ±' +
                Math.round(point.accuracy) + 'm'
            )
        );

        detail.appendChild(
            btn(
                'Refine Location',
                () => beginCalibration(key),
                'btn primary full'
            )
        );

        detail.appendChild(
            btn(
                'Replace Location',
                () => {
                    if (confirm(
                        'Replace previous readings for this point?'
                    )) {
                        beginCalibration(key, true);
                    }
                },
                'btn secondary full'
            )
        );

        detail.appendChild(
            btn(
                'Remove Point',
                async () => {
                    if (!confirm('Remove this calibration point?')) {
                        return;
                    }

                    await updateStore(store => {
                        const calibration = {
                            ...(store.calibration || {})
                        };

                        delete calibration[key];

                        return {
                            ...store,
                            calibration
                        };
                    });

                    container.replaceChildren();

                    resetMap();
                    drawMap();
                },
                'btn danger full'
            )
        );

        container.appendChild(detail);
    }

    function renderCalibration() {
        const calibration = currentStore().calibration || {};

        const count = Object.keys(POINTS).filter(
            key => Boolean(calibration[key])
        ).length;

        $('calibration-progress').style.width =
            count / 6 * 100 + '%';

        $('calibration-count').textContent =
            count + ' of 6 calibration points recorded';

        document.querySelectorAll('.cal-point').forEach(button => {
            const key = button.dataset.point;

            const point = calibration[key];

            const samples = (point?.history || []).reduce(
                (sum, entry) => sum + entry.sampleCount,
                0
            );

            const preliminary = Boolean(
                point &&
                samples < SETTINGS.calibrationMinimumSamples
            );

            button.textContent =
                (!point ? '○ ' : preliminary ? '⚠ ' : '✓ ') +
                POINTS[key];

            button.classList.toggle('recorded', Boolean(point));
            button.classList.toggle('preliminary', preliminary);

            button.disabled = Boolean(calibrationJob);
        });

        $('reset-calibration').disabled =
            Boolean(calibrationJob);

        const dimensions = $('store-dimensions');

        const status = $('calibration-status');

        status.className = 'muted';

        if (!geometry) {
            dimensions.textContent = 'Awaiting four corners';

            status.textContent =
                'North-up map until all four corners are recorded.';

        } else if (!geometry.valid) {
            dimensions.textContent = 'Check calibration';

            status.textContent =
                '⚠ Corner measurements appear inconsistent. ' +
                'Check orientation or refine the points.';

            status.classList.add('error');

        } else {
            dimensions.textContent =
                Math.round(geometry.width) + 'm × ' +
                Math.round(geometry.depth) + 'm';

            status.textContent =
                '✓ Approximate boundaries established. ' +
                'Back of store faces upward.';

            status.classList.add('good');
        }
    }

    document.querySelectorAll('.cal-point').forEach(button => {
        button.onclick = () => {
            showCalibrationPoint(button.dataset.point);
        };
    });

    $('cancel-calibration').onclick = cancelCalibration;

    $('reset-calibration').onclick = async () => {
        if (!confirm(
            'Reset all six calibration points? ' +
            'Historical shopping and product observations ' +
            'will be preserved.'
        )) return;

        await updateStore(store => ({
            ...store,
            calibration: {}
        }));

        $('calibration-detail').replaceChildren();

        resetMap();
        drawMap();
    };

    /* =======================================================
       LOCATION LEARNING
       ======================================================= */

    function estimateLocation(samples) {
        const usable = samples
            .filter(sample =>
                sample.location &&
                sample.location.accuracy <= SETTINGS.maxAccuracy &&
                boundaryWeight(sample.location) > 0
            )
            .sort((a, b) => b.checkedAt - a.checkedAt)
            .slice(0, SETTINGS.maxLocationSamples);

        if (!usable.length) return null;

        const center = {
            lat: median(usable.map(s => s.location.lat)),
            lng: median(usable.map(s => s.location.lng))
        };

        const distances = usable.map(
            sample => distance(center, sample.location)
        );

        const typicalSpread = median(distances);

        const cutoff = Math.max(
            SETTINGS.outlierMeters,
            typicalSpread * 2.5
        );

        const accepted = usable.length < 4
            ? usable
            : usable.filter(
                sample => distance(
                    center,
                    sample.location
                ) <= cutoff
            );

        let totalWeight = 0;
        let lat = 0;
        let lng = 0;

        for (const sample of accepted) {
            const accuracy = Math.max(
                3,
                sample.location.accuracy
            );

            const weight =
                recency(sample.checkedAt) *
                boundaryWeight(sample.location) /
                (accuracy * accuracy);

            totalWeight += weight;

            lat += sample.location.lat * weight;
            lng += sample.location.lng * weight;
        }

        if (!totalWeight) return null;

        const estimate = {
            lat: lat / totalWeight,
            lng: lng / totalWeight
        };

        const spread = median(
            accepted.map(
                sample => distance(estimate, sample.location)
            )
        );

        const accuracy = median(
            accepted.map(sample => sample.location.accuracy)
        );

        const trips = new Set(
            accepted.map(sample => sample.tripId)
        ).size;

        let confidence = 'Low';

        if (trips >= 5 && spread <= 8 && accuracy <= 10) {
            confidence = 'High';

        } else if (
            trips >= 2 &&
            spread <= 16 &&
            accuracy <= 20
        ) {
            confidence = 'Moderate';
        }

        return {
            ...estimate,
            spread,
            accuracy,
            confidence,
            count: accepted.length,
            rejected: usable.length - accepted.length,
            samples: accepted
        };
    }

    function buildModel() {
        model = new Map();

        geometry = getStoreGeometry();

        storeTrips = learnedTrips
            .filter(trip => trip.storeId === storeId)
            .sort((a, b) => b.finishedAt - a.finishedAt)
            .slice(0, SETTINGS.learningTripLimit);

        function productFor(event) {
            if (!model.has(event.key)) {
                model.set(event.key, {
                    key: event.key,
                    name: event.name,
                    category: event.category,

                    samples: [],
                    associations: new Map(),
                    trips: new Set(),

                    progressTotal: 0,
                    progressWeight: 0,

                    lastPurchased: 0,

                    location: null,
                    progress: null
                });
            }

            return model.get(event.key);
        }

        function associate(product, key, score) {
            const previous = product.associations.get(key) || 0;

            product.associations.set(key, previous + score);
        }

        for (const trip of storeTrips) {
            const events = [...trip.events].sort(
                (a, b) => a.checkedAt - b.checkedAt
            );

            const weight = recency(trip.finishedAt);

            for (let i = 0; i < events.length; i++) {
                const event = events[i];

                const product = productFor(event);

                product.trips.add(trip.id);

                product.lastPurchased = Math.max(
                    product.lastPurchased,
                    event.checkedAt
                );

                product.samples.push({
                    ...event,
                    tripId: trip.id
                });

                if (events.length >= 3) {
                    const progress = i / (events.length - 1);

                    product.progressTotal += progress * weight;
                    product.progressWeight += weight;
                }

                for (
                    let j = i + 1;
                    j < events.length &&
                    j <= i + SETTINGS.relationshipSteps;
                    j++
                ) {
                    const other = events[j];

                    if (event.key === other.key) continue;

                    const seconds =
                        (other.checkedAt - event.checkedAt) /
                        1000;

                    if (seconds > SETTINGS.relationshipSeconds) {
                        break;
                    }

                    const rapidTapPenalty =
                        seconds < 2 ? 0.25 : 1;

                    const score =
                        weight *
                        Math.exp(-seconds / 35) *
                        rapidTapPenalty /
                        (j - i);

                    const otherProduct = productFor(other);

                    associate(product, other.key, score);
                    associate(otherProduct, event.key, score);
                }
            }
        }

        for (const product of model.values()) {
            product.location = estimateLocation(
                product.samples
            );

            product.progress = product.progressWeight
                ? product.progressTotal / product.progressWeight
                : null;
        }
    }

    function rebuildLearning() {
        buildModel();
        renderAll();
    }

    function relatedProducts(product) {
        if (!product) return [];

        return [...product.associations.entries()]
            .map(([key, score]) => ({
                product: model.get(key),
                score
            }))
            .filter(entry => entry.product)
            .sort((a, b) => b.score - a.score);
    }

    /* =======================================================
       SMART ROUTE
       ======================================================= */

    function directionProgress(location) {
        const direction = currentStore().direction;

        if (
            !location ||
            !geometry?.valid ||
            direction === 'auto'
        ) {
            return null;
        }

        const point = geometry.local(location);

        const normalizedX =
            point.x / Math.max(geometry.width / 2, 1);

        const normalizedY =
            point.y / Math.max(geometry.depth / 2, 1);

        const entrance = currentStore().calibration?.entrance;

        const start = entrance
            ? geometry.local(entrance)
            : {
                x: -geometry.width / 2,
                y: -geometry.depth / 2
            };

        const startAngle = Math.atan2(
            start.y / (geometry.depth / 2),
            start.x / (geometry.width / 2)
        );

        const targetAngle = Math.atan2(
            normalizedY,
            normalizedX
        );

        const circle = Math.PI * 2;

        const difference =
            direction === 'counterclockwise'
                ? targetAngle - startAngle
                : startAngle - targetAngle;

        return (
            (difference % circle + circle) % circle
        ) / circle;
    }

    function predictedProgress(item) {
        const product = model.get(normalize(item.name));

        const direction = directionProgress(product?.location);

        if (product?.progress != null) {
            if (direction !== null) {
                return product.progress * 0.85 +
                    direction * 0.15;
            }

            return product.progress;
        }

        if (direction !== null) return direction;

        const category = categoryFor(item.name).label;

        const similar = [...model.values()].filter(product =>
            category !== 'Other' &&
            product.category === category &&
            product.progress !== null
        );

        if (similar.length) {
            return median(similar.map(p => p.progress));
        }

        return 1.1;
    }

    function smartRoute() {
        const active = state.items.filter(
            item => !item.completed
        );

        const lastEvent = session?.events.at(-1);

        const lastProduct = lastEvent
            ? model.get(lastEvent.key)
            : null;

        const position = usablePosition();

        return active.map(item => {
            const key = normalize(item.name);

            const product = model.get(key);

            const nearbyDistance = distance(
                position,
                product?.location
            );

            let score = predictedProgress(item);

            if (nearbyDistance < SETTINGS.nearbyMeters) {
                score -= 1.5;
            }

            const relationship =
                lastProduct?.associations.get(key) || 0;

            score -= Math.min(0.65, relationship * 0.18);

            return {
                item,
                product,
                score,
                nearbyDistance
            };

        }).sort((a, b) => a.score - b.score);
    }

    /* =======================================================
       LIST RENDERING
       ======================================================= */

    function productRow(item, options = {}) {
        const row = el('div', 'product-row');

        if (item.completed) row.classList.add('completed');

        if (options.number != null) {
            row.appendChild(
                el('span', 'route-number', options.number)
            );
        }

        const checkbox = el('input');

        checkbox.type = 'checkbox';
        checkbox.checked = item.completed;

        checkbox.setAttribute(
            'aria-label',
            'Check off ' + item.name
        );

        checkbox.onchange = () => toggleComplete(item.id);

        row.appendChild(checkbox);

        const info = el('div', 'product-info');

        const name = el('div', 'product-name', item.name);

        name.onclick = () => editItem(item);

        info.appendChild(name);

        if (options.note) {
            info.appendChild(el('small', '', options.note));
        }

        row.appendChild(info);

        if (
            options.find &&
            model.has(normalize(item.name))
        ) {
            row.appendChild(
                btn(
                    'Find',
                    () => {
                        switchView('map');
                        selectProduct(normalize(item.name));
                    },
                    'small-button find'
                )
            );
        }

        if (options.edit !== false) {
            row.appendChild(
                btn(
                    'Move',
                    () => showCategoryPicker(item),
                    'small-button'
                )
            );

            const remove = btn(
                '✕',
                () => deleteItem(item.id),
                'delete-button'
            );

            remove.setAttribute(
                'aria-label',
                'Delete ' + item.name
            );

            row.appendChild(remove);
        }

        return row;
    }

    function renderList() {
        const container = $('list-view');

        if (sortable) {
            sortable.destroy();
            sortable = null;
        }

        container.replaceChildren();

        if (!state.items.length) {
            container.appendChild(
                el(
                    'div',
                    'empty-state',
                    'Your grocery list is empty. Start adding items!'
                )
            );

            return;
        }

        if (listMode === 'route') {
            const panel = el('div', 'panel');

            panel.appendChild(
                el('div', 'subtitle', '🛒 Smart Route')
            );

            if (!storeTrips.length) {
                panel.appendChild(
                    el(
                        'div',
                        'muted',
                        'Complete a shopping session to begin ' +
                        'learning your usual route.'
                    )
                );
            }

            smartRoute().forEach((entry, index) => {
                let note = 'Still learning';

                if (
                    entry.nearbyDistance <
                    SETTINGS.nearbyMeters
                ) {
                    note = '📍 Possibly nearby';

                } else if (entry.product?.progress != null) {
                    note =
                        'Usually around ' +
                        Math.round(entry.product.progress * 100) +
                        '% through your trip';
                }

                panel.appendChild(
                    productRow(entry.item, {
                        number: index + 1,
                        note,
                        find: true,
                        edit: false
                    })
                );
            });

            const completed = state.items.filter(
                item => item.completed
            );

            if (completed.length) {
                panel.appendChild(
                    el('div', 'subtitle', 'In your cart')
                );

                completed.forEach(item => {
                    panel.appendChild(
                        productRow(item, { edit: false })
                    );
                });
            }

            container.appendChild(panel);

            return;
        }

        const grouped = new Map();

        for (const item of state.items) {
            const category = categoryFor(item.name);

            if (!grouped.has(category.label)) {
                grouped.set(category.label, {
                    category,
                    items: []
                });
            }

            grouped.get(category.label).items.push(item);
        }

        const defaultOrder = [
            ...CATEGORIES.map(category => category.label),
            'Other'
        ];

        const order = [
            ...state.categoryOrder,
            ...defaultOrder.filter(
                category => !state.categoryOrder.includes(category)
            )
        ];

        const grid = el('div', 'section-grid');

        for (const label of order) {
            if (!grouped.has(label)) continue;

            const group = grouped.get(label);

            const card = el('div', 'section-card');

            card.dataset.category = label;

            card.style.borderTopColor = group.category.color;

            card.classList.toggle(
                'collapsed',
                collapsed.has(label)
            );

            const header = el('div', 'section-card-header');

            const handle = el('span', 'drag-handle', '⠿');

            handle.onclick = event => event.stopPropagation();

            const title = el('h3', 'section-card-title', label);

            const activeCount = group.items.filter(
                item => !item.completed
            ).length;

            const count = el(
                'span',
                'section-card-count',
                activeCount + ' item' +
                (activeCount === 1 ? '' : 's')
            );

            const arrow = el('span', 'collapse-arrow', '▼');

            header.append(handle, title, count, arrow);

            header.onclick = () => {
                const isCollapsed =
                    card.classList.toggle('collapsed');

                if (isCollapsed) {
                    collapsed.add(label);
                } else {
                    collapsed.delete(label);
                }

                save('collapsedCategories', [...collapsed]);
            };

            card.appendChild(header);

            const contents = el('div', 'card-items');

            for (const item of group.items) {
                contents.appendChild(productRow(item));
            }

            card.appendChild(contents);

            grid.appendChild(card);
        }

        container.appendChild(grid);

        if (window.Sortable && grid.children.length > 1) {
            sortable = new Sortable(grid, {
                handle: '.drag-handle',
                animation: 150,

                onEnd() {
                    const visible = Array.from(
                        grid.children
                    ).map(card => card.dataset.category);

                    mutate(previous => ({
                        ...previous,

                        categoryOrder: [
                            ...visible,

                            ...previous.categoryOrder.filter(
                                label => !visible.includes(label)
                            )
                        ]
                    }));
                }
            });
        }
    }

    /* =======================================================
       MAP PROJECTION
       ======================================================= */

    function createProjection(locations) {
        if (geometry?.valid) {
            const range = Math.max(
                geometry.width,
                geometry.depth
            ) + 18;

            const scale = 880 / range * zoom;

            function project(position) {
                const p = geometry.local(position);

                return {
                    x: 500 + p.x * scale + panX,
                    y: 500 - p.y * scale + panY
                };
            }

            return {
                project,
                scale,

                bounds: {
                    x: 500 - geometry.width * scale / 2 + panX,
                    y: 500 - geometry.depth * scale / 2 + panY,
                    width: geometry.width * scale,
                    height: geometry.depth * scale
                }
            };
        }

        const anchor = {
            lat: median(locations.map(p => p.lat)),
            lng: median(locations.map(p => p.lng))
        };

        const points = locations.map(
            location => offset(anchor, location)
        );

        const xs = points.map(p => p.x);
        const ys = points.map(p => p.y);

        const centerX =
            (Math.min(...xs) + Math.max(...xs)) / 2;

        const centerY =
            (Math.min(...ys) + Math.max(...ys)) / 2;

        const range = Math.max(
            55,
            Math.max(...xs) - Math.min(...xs) + 25,
            Math.max(...ys) - Math.min(...ys) + 25
        );

        const scale = 880 / range * zoom;

        function project(position) {
            const point = offset(anchor, position);

            return {
                x: 500 + (point.x - centerX) * scale + panX,
                y: 500 - (point.y - centerY) * scale + panY
            };
        }

        return {
            project,
            scale,
            bounds: null
        };
    }

    function themeColor(name) {
        return getComputedStyle(
            document.documentElement
        ).getPropertyValue(name).trim();
    }

    function circle(x, y, radius, color) {
        ctx.beginPath();

        ctx.arc(x, y, radius, 0, Math.PI * 2);

        ctx.fillStyle = color;
        ctx.fill();
    }

    function drawLabel(text, x, y, color) {
        ctx.font = '600 25px -apple-system, sans-serif';

        const width = ctx.measureText(text).width + 24;

        const left = clamp(
            x - width / 2,
            5,
            Math.max(5, 995 - width)
        );

        ctx.fillStyle = themeColor('--map-label');

        ctx.fillRect(left, y - 29, width, 40);

        ctx.textAlign = 'center';
        ctx.fillStyle = color;

        ctx.fillText(text, left + width / 2, y);
    }

    function drawHeat(x, y, radius, strength) {
        const gradient = ctx.createRadialGradient(
            x, y, 0, x, y, radius
        );

        gradient.addColorStop(
            0,
            `rgba(232,52,29,${strength})`
        );

        gradient.addColorStop(
            0.35,
            `rgba(255,148,0,${strength * 0.8})`
        );

        gradient.addColorStop(
            0.70,
            `rgba(255,220,20,${strength * 0.45})`
        );

        gradient.addColorStop(
            1,
            'rgba(255,220,0,0)'
        );

        ctx.fillStyle = gradient;

        ctx.fillRect(
            x - radius,
            y - radius,
            radius * 2,
            radius * 2
        );
    }

    function drawRoute(points, project, color, width, dashed) {
        if (points.length < 2) return;

        ctx.save();

        ctx.beginPath();

        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        if (dashed) ctx.setLineDash([15, 12]);

        points.forEach((position, index) => {
            const p = project(position);

            if (!index) {
                ctx.moveTo(p.x, p.y);
            } else {
                ctx.lineTo(p.x, p.y);
            }
        });

        ctx.stroke();
        ctx.restore();
    }

    function drawMap() {
        hitTargets = [];

        ctx.clearRect(0, 0, 1000, 1000);

        ctx.fillStyle = themeColor('--map-background');

        ctx.fillRect(0, 0, 1000, 1000);

        const calibration = currentStore().calibration || {};

        const products = [...model.values()].filter(
            product => product.location
        );

        const pending = (session?.events || [])
            .filter(event =>
                event.location &&
                boundaryWeight(event.location) > 0
            );

        const position = usablePosition();

        const locations = [
            ...products.map(product => product.location),
            ...Object.values(calibration),
            ...pending.map(event => event.location)
        ];

        if (!locations.length && position) {
            locations.push(position);
        }

        if (!locations.length) {
            ctx.textAlign = 'center';

            ctx.fillStyle = themeColor('--primary');

            ctx.font = 'bold 40px -apple-system, sans-serif';

            ctx.fillText('Your map starts here', 500, 430);

            ctx.fillStyle = themeColor('--muted');

            ctx.font = '28px -apple-system, sans-serif';

            ctx.fillText(
                'Start Shopping and check off items.',
                500,
                500
            );

            ctx.fillText(
                'Grocery Gang will learn their locations.',
                500,
                550
            );

            return;
        }

        const {
            project,
            scale,
            bounds
        } = createProjection(locations);

        if (bounds) {
            ctx.fillStyle = themeColor('--map-store');

            ctx.fillRect(
                bounds.x,
                bounds.y,
                bounds.width,
                bounds.height
            );
        }

        let gridMeters = 10;

        if (scale * gridMeters < 55) gridMeters = 20;
        if (scale * gridMeters > 250) gridMeters = 5;

        const spacing = scale * gridMeters;

        const gridX =
            ((500 + panX) % spacing + spacing) % spacing;

        const gridY =
            ((500 + panY) % spacing + spacing) % spacing;

        ctx.strokeStyle = themeColor('--map-grid');
        ctx.lineWidth = 1.5;

        for (let x = gridX; x < 1000; x += Math.max(5, spacing)) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, 1000);
            ctx.stroke();
        }

        for (let y = gridY; y < 1000; y += Math.max(5, spacing)) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(1000, y);
            ctx.stroke();
        }

        if (bounds) {
            ctx.strokeStyle = themeColor('--map-outline');

            ctx.lineWidth = 5;

            ctx.strokeRect(
                bounds.x,
                bounds.y,
                bounds.width,
                bounds.height
            );
        }

        ctx.font = '23px -apple-system, sans-serif';

        ctx.textAlign = 'left';

        ctx.fillStyle = themeColor('--muted');

        ctx.fillText(
            bounds ? '↑ Back of store' : '↑ North',
            18,
            36
        );

        ctx.fillText(
            gridMeters + 'm grid',
            18,
            978
        );

        const activeKeys = new Set(
            state.items
                .filter(item => !item.completed)
                .map(item => normalize(item.name))
        );

        const selected = model.get(selectedKey);

        const visible = products.filter(product =>
            mapMode === 'all' ||
            mapMode === 'heat' ||
            activeKeys.has(product.key) ||
            product.key === selectedKey
        );

        if (mapMode === 'heat' || selected) {
            const heatProducts = selected
                ? [selected]
                : visible;

            for (const product of heatProducts) {
                if (!product.location) continue;

                for (const sample of product.location.samples) {
                    const p = project(sample.location);

                    const radius = clamp(
                        scale * Math.max(
                            6,
                            sample.location.accuracy
                        ),
                        35,
                        350
                    );

                    const strength =
                        0.34 *
                        recency(sample.checkedAt) *
                        boundaryWeight(sample.location);

                    drawHeat(
                        p.x,
                        p.y,
                        radius,
                        strength
                    );
                }
            }
        }

        if (mapMode === 'routes') {
            for (const trip of storeTrips.slice(0, 15)) {
                const points = trip.events
                    .filter(event =>
                        event.location &&
                        boundaryWeight(event.location) > 0
                    )
                    .map(event => event.location);

                drawRoute(
                    points,
                    project,
                    'rgba(95,150,110,0.22)',
                    5,
                    false
                );
            }

            const suggested = smartRoute()
                .filter(entry => entry.product?.location)
                .map(entry => entry.product.location);

            if (position) {
                suggested.unshift(position);

            } else if (calibration.entrance) {
                suggested.unshift(calibration.entrance);
            }

            if (calibration.checkout) {
                suggested.push(calibration.checkout);
            }

            drawRoute(
                suggested,
                project,
                '#1976d2',
                7,
                true
            );
        }

        for (const event of pending) {
            const p = project(event.location);

            circle(p.x, p.y, 14, '#ffffff');
            circle(p.x, p.y, 8, '#90ad94');
        }

        visible.sort((a, b) =>
            Number(a.key === selectedKey) -
            Number(b.key === selectedKey)
        );

        const labelPositions = [];

        for (const product of visible) {
            const p = project(product.location);

            const chosen = product.key === selectedKey;

            const color = chosen ? '#ed7200' : '#309444';

            const radius = chosen ? 19 : 12;

            if (mapMode !== 'heat' || chosen) {
                circle(p.x, p.y, radius + 4, '#ffffff');
                circle(p.x, p.y, radius, color);
            }

            hitTargets.push({
                x: p.x,
                y: p.y,
                key: product.key
            });

            const collision = labelPositions.some(
                other =>
                    Math.abs(other.x - p.x) < 195 &&
                    Math.abs(other.y - p.y) < 55
            );

            if (
                chosen ||
                (
                    mapMode !== 'heat' &&
                    !collision &&
                    p.x > -20 &&
                    p.x < 1020 &&
                    p.y > 30 &&
                    p.y < 1000
                )
            ) {
                const label = product.name.length > 20
                    ? product.name.slice(0, 18) + '…'
                    : product.name;

                drawLabel(
                    label,
                    p.x,
                    p.y - 25,
                    color
                );

                labelPositions.push(p);
            }
        }

        if (calibration.entrance) {
            const p = project(calibration.entrance);

            circle(p.x, p.y, 14, '#ffffff');
            circle(p.x, p.y, 9, '#607d8b');

            drawLabel(
                '🚪 Entrance',
                p.x,
                p.y + 43,
                '#64849a'
            );
        }

        if (calibration.checkout) {
            const p = project(calibration.checkout);

            circle(p.x, p.y, 14, '#ffffff');
            circle(p.x, p.y, 9, '#9c49b8');

            drawLabel(
                '🛒 Checkout',
                p.x,
                p.y - 26,
                '#ab57bd'
            );
        }

        if (position) {
            const p = project(position);

            circle(
                p.x,
                p.y,
                position.accuracy * scale,
                'rgba(33,150,243,0.15)'
            );

            circle(p.x, p.y, 22, '#ffffff');
            circle(p.x, p.y, 15, '#1976d2');

            drawLabel(
                'You',
                p.x,
                p.y - 33,
                '#1976d2'
            );
        }
    }

    /* =======================================================
       MAP INTERACTION
       ======================================================= */

    function resetMap() {
        zoom = 1;
        panX = 0;
        panY = 0;

        selectedKey = null;

        $('map-search').value = '';
        $('search-results').replaceChildren();
    }

    $('zoom-in').onclick = () => {
        zoom = clamp(zoom * 1.35, 0.35, 10);
        drawMap();
    };

    $('zoom-out').onclick = () => {
        zoom = clamp(zoom / 1.35, 0.35, 10);
        drawMap();
    };

    $('reset-map').onclick = () => {
        resetMap();
        renderMap();
    };

    const pointers = new Map();

    let dragStart = null;

    let pinchDistance = null;

    let moved = false;

    function canvasPoint(event) {
        const rect = canvas.getBoundingClientRect();

        return {
            x: (event.clientX - rect.left) * 1000 / rect.width,
            y: (event.clientY - rect.top) * 1000 / rect.height
        };
    }

    canvas.addEventListener('pointerdown', event => {
        canvas.setPointerCapture(event.pointerId);

        const point = canvasPoint(event);

        pointers.set(event.pointerId, point);

        if (pointers.size === 1) {
            moved = false;

            dragStart = {
                ...point,
                panX,
                panY
            };

        } else {
            moved = true;
            dragStart = null;

            const [a, b] = [...pointers.values()];

            pinchDistance = Math.hypot(
                a.x - b.x,
                a.y - b.y
            );
        }
    });

    canvas.addEventListener('pointermove', event => {
        if (!pointers.has(event.pointerId)) return;

        const point = canvasPoint(event);

        pointers.set(event.pointerId, point);

        if (pointers.size >= 2) {
            const [a, b] = [...pointers.values()];

            const nextDistance = Math.hypot(
                a.x - b.x,
                a.y - b.y
            );

            if (pinchDistance > 0) {
                zoom = clamp(
                    zoom * nextDistance / pinchDistance,
                    0.35,
                    10
                );
            }

            pinchDistance = nextDistance;
            moved = true;

            drawMap();

        } else if (dragStart) {
            const dx = point.x - dragStart.x;
            const dy = point.y - dragStart.y;

            if (Math.hypot(dx, dy) > 12) {
                moved = true;
            }

            if (moved) {
                panX = dragStart.panX + dx;
                panY = dragStart.panY + dy;

                drawMap();
            }
        }
    });

    canvas.addEventListener('pointerup', event => {
        const point = canvasPoint(event);

        pointers.delete(event.pointerId);

        if (!moved && !pointers.size) {
            const matching = hitTargets
                .map(target => ({
                    ...target,

                    distance: Math.hypot(
                        target.x - point.x,
                        target.y - point.y
                    )
                }))
                .filter(target => target.distance < 45)
                .sort((a, b) => a.distance - b.distance);

            if (matching.length) {
                selectProduct(matching[0].key, false);
            } else {
                selectedKey = null;
                $('map-search').value = '';
                renderMap();
            }
        }

        dragStart = null;
        pinchDistance = null;
    });

    canvas.addEventListener('pointercancel', event => {
        pointers.delete(event.pointerId);

        dragStart = null;
        pinchDistance = null;
        moved = true;
    });

    /* =======================================================
       SEARCH AND PRODUCT DETAILS
       ======================================================= */

    function selectProduct(key, reset = true) {
        const product = model.get(key);

        if (!product) return;

        selectedKey = key;

        $('map-search').value = product.name;
        $('search-results').replaceChildren();

        if (reset) {
            zoom = 1;
            panX = 0;
            panY = 0;
        }

        renderMap();
    }

    $('map-search').oninput = event => {
        const query = event.target.value.trim().toLowerCase();

        const results = $('search-results');

        results.replaceChildren();

        if (!query) {
            selectedKey = null;
            renderMap();
            return;
        }

        const matches = [...model.values()]
            .filter(product =>
                product.name.toLowerCase().includes(query) ||
                product.key.includes(query)
            )
            .sort((a, b) => b.trips.size - a.trips.size)
            .slice(0, 15);

        for (const product of matches) {
            results.appendChild(
                btn(
                    product.name,
                    () => selectProduct(product.key),
                    'chip'
                )
            );
        }

        if (!matches.length) {
            results.appendChild(
                el(
                    'div',
                    'muted',
                    'No matching learned products yet.'
                )
            );
        }
    };

    function renderSelectedProduct() {
        const container = $('selected-product');

        container.replaceChildren();

        const product = model.get(selectedKey);

        if (!product) return;

        const detail = el('div', 'detail-box');

        detail.appendChild(
            el('strong', '', product.name)
        );

        detail.appendChild(
            el(
                'div',
                '',
                'Observed on ' + product.trips.size + ' trips'
            )
        );

        if (product.location) {
            const location = product.location;

            detail.appendChild(
                el(
                    'div',
                    '',
                    'Location confidence: ' +
                    location.confidence
                )
            );

            detail.appendChild(
                el(
                    'div',
                    'muted',
                    location.count + ' usable readings · ' +
                    Math.round(location.spread) +
                    'm median spread · GPS ±' +
                    Math.round(location.accuracy) + 'm typical'
                )
            );

            if (geometry?.valid) {
                const point = geometry.local(location);

                const x = point.x / geometry.width + 0.5;
                const y = point.y / geometry.depth + 0.5;

                const horizontal =
                    x < 0.33 ? 'left' :
                    x > 0.67 ? 'right' : 'center';

                const vertical =
                    y < 0.33 ? 'front' :
                    y > 0.67 ? 'back' : 'middle';

                detail.appendChild(
                    el(
                        'div',
                        '',
                        'Estimated area: ' +
                        vertical + ' ' + horizontal
                    )
                );
            }

        } else {
            detail.appendChild(
                el(
                    'div',
                    'muted',
                    'Still learning this product’s location.'
                )
            );
        }

        detail.appendChild(
            el(
                'div',
                'muted',
                'Last purchased: ' +
                dateLabel(product.lastPurchased)
            )
        );

        const related = relatedProducts(product).slice(0, 6);

        if (related.length) {
            detail.appendChild(
                el(
                    'div',
                    'subtitle',
                    'Usually picked up near'
                )
            );

            for (const entry of related) {
                detail.appendChild(
                    btn(
                        entry.product.name,
                        () => selectProduct(entry.product.key),
                        'chip'
                    )
                );
            }
        }

        const listed = state.items.some(item =>
            !item.completed &&
            normalize(item.name) === product.key
        );

        if (!listed) {
            detail.appendChild(
                btn(
                    '+ Add to grocery list',
                    () => addItem(product.name),
                    'btn primary full'
                )
            );
        }

        detail.appendChild(
            btn(
                'Clear selection',
                () => {
                    selectedKey = null;
                    $('map-search').value = '';
                    renderMap();
                },
                'btn secondary full'
            )
        );

        container.appendChild(detail);
    }

    function renderSuggestions() {
        const container = $('map-suggestions');

        container.replaceChildren();

        const route = smartRoute();

        const nearby = route.filter(
            entry => entry.nearbyDistance <= SETTINGS.nearbyMeters
        );

        const lastEvent = session?.events.at(-1);

        const lastProduct = lastEvent
            ? model.get(lastEvent.key)
            : null;

        const shown = new Set(
            nearby.map(entry => entry.item.id)
        );

        const associated = route.filter(entry =>
            !shown.has(entry.item.id) &&
            lastProduct?.associations.has(
                normalize(entry.item.name)
            )
        ).slice(0, 5);

        for (const entry of associated) {
            shown.add(entry.item.id);
        }

        const next = route.filter(
            entry => !shown.has(entry.item.id)
        ).slice(0, 5);

        function section(title, entries, description) {
            if (!entries.length) return;

            const panel = el('div', 'panel');

            panel.appendChild(el('div', 'subtitle', title));

            for (const entry of entries) {
                panel.appendChild(
                    productRow(entry.item, {
                        note: description(entry),
                        edit: false,
                        find: true
                    })
                );
            }

            container.appendChild(panel);
        }

        section(
            '📍 Possibly nearby',
            nearby,
            entry =>
                'Estimated ~' +
                Math.round(entry.nearbyDistance) +
                'm away · ' +
                entry.product.location.confidence +
                ' confidence'
        );

        section(
            'Often picked up together',
            associated,
            () => 'Historically near ' + lastEvent.name
        );

        section(
            'Up next',
            next,
            entry => entry.product
                ? 'Based on your shopping history'
                : 'Still learning this item'
        );

        const unlearned = route.filter(
            entry => !entry.product?.location
        );

        if (unlearned.length) {
            const panel = el('div', 'panel');

            panel.append(
                el(
                    'div',
                    'subtitle',
                    'Still learning · ' + unlearned.length
                ),

                el(
                    'div',
                    'muted',
                    'Check these products off while shopping ' +
                    'to teach Grocery Gang their locations.'
                )
            );

            for (const entry of unlearned) {
                panel.appendChild(
                    el('span', 'chip', entry.item.name)
                );
            }

            container.appendChild(panel);
        }
    }

    function renderMap() {
        document.querySelectorAll('[data-map-mode]')
            .forEach(button => {
                button.classList.toggle(
                    'active',
                    button.dataset.mapMode === mapMode
                );
            });

        const descriptions = {
            list:
                'Estimated locations of items remaining on your list.',

            all:
                'All products with learned locations. ' +
                'Tap a point for details.',

            heat:
                'Historical checkoff density. Search for an ' +
                'individual product to isolate its observations.',

            routes:
                'Faint lines show historical checkoff sequences. ' +
                'The dashed line suggests your remaining order. ' +
                'Lines are not verified walkable paths.'
        };

        $('map-description').textContent =
            descriptions[mapMode];

        const located = [...model.values()].filter(
            product => product.location
        ).length;

        $('learning-stats').replaceChildren(
            stat(storeTrips.length, 'Learned trips'),
            stat(model.size, 'Products'),
            stat(located, 'Locations')
        );

        renderSelectedProduct();
        renderCalibration();

        if (currentView === 'map') {
            drawMap();
            renderSuggestions();
        }
    }

    /* =======================================================
       HISTORY AND LEARNING DATA
       ======================================================= */

    function renderHistory() {
        const total = state.trips.reduce(
            (sum, trip) => sum + trip.items.length,
            0
        );

        const average = state.trips.length
            ? (total / state.trips.length).toFixed(1)
            : '0';

        $('history-stats').replaceChildren(
            stat(state.trips.length, 'Total trips'),
            stat(total, 'Items purchased'),
            stat(average, 'Items per trip')
        );

        const container = $('history-content');

        container.replaceChildren();

        if (!state.trips.length) {
            container.appendChild(
                el(
                    'div',
                    'empty-state',
                    'Complete a grocery trip to start tracking history.'
                )
            );
        }

        const groups = new Map();

        const history = [...state.trips].sort(
            (a, b) => new Date(b.date) - new Date(a.date)
        );

        for (const trip of history) {
            const date = dateLabel(trip.date);

            if (!groups.has(date)) {
                groups.set(date, []);
            }

            groups.get(date).push(trip);
        }

        for (const [date, trips] of groups) {
            const group = el('div', 'history-group');

            group.appendChild(
                el(
                    'h3',
                    'history-date',
                    date + ' · ' + trips.length +
                    ' trip' + (trips.length === 1 ? '' : 's')
                )
            );

            for (const trip of trips) {
                const card = el('details', 'trip-card');

                const storeName = trip.storeName
                    ? ' · ' + trip.storeName
                    : '';

                card.appendChild(
                    el(
                        'summary',
                        '',
                        timeLabel(trip.date) +
                        storeName +
                        ' · ' + trip.items.length + ' items'
                    )
                );

                const entries = [...trip.items];

                if (entries.every(item => item.checkedAt)) {
                    entries.sort(
                        (a, b) => a.checkedAt - b.checkedAt
                    );
                }

                for (const item of entries) {
                    const row = el('div', 'trip-item');

                    row.append(
                        el('span', '', item.name),

                        el(
                            'span',
                            'trip-category',
                            item.section || 'Other'
                        )
                    );

                    card.appendChild(row);
                }

                group.appendChild(card);
            }

            container.appendChild(group);
        }

        const observations = learnedTrips.reduce(
            (sum, trip) => sum + trip.events.length,
            0
        );

        $('learning-data-summary').textContent =
            learnedTrips.length + ' learning trips · ' +
            observations + ' checkoff observations · ' +
            stores.length + ' stores. ' +
            (
                LEARNING_CLOUD
                    ? 'Shared Firebase learning enabled.'
                    : 'Learning data is stored on this device.'
            );

        $('upload-learning').classList.toggle(
            'hidden',
            !LEARNING_CLOUD
        );

        const learningHistory = $('learning-history');

        learningHistory.replaceChildren();

        const ordered = [...learnedTrips].sort(
            (a, b) => b.finishedAt - a.finishedAt
        );

        for (const trip of ordered) {
            const wrapper = el('div', 'learning-trip');

            const row = el('div', 'row');

            const name = stores.find(
                store => store.id === trip.storeId
            )?.name || 'Store';

            row.appendChild(
                el(
                    'span',
                    '',
                    name + ' · ' +
                    dateLabel(trip.finishedAt) +
                    ' · ' + trip.events.length + ' items'
                )
            );

            row.appendChild(
                btn(
                    'Remove',
                    () => removeLearningTrip(trip.id),
                    'small-button'
                )
            );

            wrapper.appendChild(row);

            learningHistory.appendChild(wrapper);
        }
    }

    async function removeLearningTrip(id) {
        if (!confirm(
            'Remove this trip from the learning model? ' +
            'The ordinary grocery purchase history will be kept.'
        )) return;

        if (LEARNING_CLOUD) {
            try {
                await learningCollection.doc(id).set({
                    deleted: true,
                    deletedAt: Date.now()
                });

            } catch (error) {
                console.error(error);

                toast('Could not remove shared learning data.');
                return;
            }
        }

        learnedTrips = learnedTrips.filter(
            trip => trip.id !== id
        );

        saveLearning();

        rebuildLearning();

        toast('Learning trip removed.');
    }

    $('export-learning').onclick = () => {
        if (!confirm(
            'This backup contains store coordinates and ' +
            'historical shopping locations. Export it to a ' +
            'private location?'
        )) return;

        const data = {
            version: 2,
            exportedAt: new Date().toISOString(),
            stores,
            learnedTrips
        };

        const blob = new Blob(
            [JSON.stringify(data, null, 2)],
            { type: 'application/json' }
        );

        const url = URL.createObjectURL(blob);

        const link = el('a');

        link.href = url;

        link.download =
            'grocery-gang-learning-' +
            new Date().toISOString().slice(0, 10) +
            '.json';

        document.body.appendChild(link);

        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 30000);
    };

    /* =======================================================
       APPLICATION RENDERING AND NAVIGATION
       ======================================================= */

    function renderShoppingStatus() {
        const status = $('shopping-status');
        const toggle = $('shopping-toggle');

        status.className = 'shopping-status';

        let message = '';

        if (session?.active) {
            toggle.textContent = 'Ⅱ Pause Shopping';
            toggle.className = 'btn warning full';

            const position = usablePosition();

            if (position) {
                message =
                    '🟢 Learning · GPS ±' +
                    Math.round(position.accuracy) + 'm';

                status.classList.add('good');

            } else if (latestPosition) {
                message =
                    '🟠 Learning sequence · GPS weak or stale';

                status.classList.add('caution');

            } else {
                message =
                    '🟢 Learning · ' +
                    (gpsMessage || 'Waiting for GPS…');
            }

            message +=
                ' · ' + session.events.length + ' recorded';

        } else if (session) {
            toggle.textContent = '▶ Resume Shopping';
            toggle.className = 'btn primary full';

            message =
                'Paused · ' +
                session.events.length +
                ' observations saved';

        } else {
            toggle.textContent = '🛒 Start Shopping';
            toggle.className = 'btn primary full';

            message =
                storeTrips.length + ' learned trips · ' +
                model.size + ' familiar products';
        }

        if (LEARNING_CLOUD) {
            message +=
                ' · ' + (learningSyncMessage || 'Shared learning');

        } else {
            message += ' · Local learning';
        }

        status.textContent = message;

        $('store-select').disabled = Boolean(session);
        $('add-store').disabled = Boolean(session);

        $('session-options').classList.toggle(
            'hidden',
            !session || session.active
        );

        $('complete-trip-btn').classList.toggle(
            'hidden',
            currentView === 'history' ||
            !state.items.some(item => item.completed)
        );
    }

    function renderAll() {
        renderShoppingStatus();

        document.querySelectorAll('[data-list-mode]')
            .forEach(button => {
                button.classList.toggle(
                    'active',
                    button.dataset.listMode === listMode
                );
            });

        if (currentView === 'list') {
            renderList();
        }

        if (currentView === 'history') {
            renderHistory();
        }

        renderMap();
    }

    function switchView(view) {
        currentView = view;

        $('view-select').value = view;

        document.querySelectorAll('[data-view]')
            .forEach(button => {
                button.classList.toggle(
                    'active',
                    button.dataset.view === view
                );
            });

        for (const name of ['list', 'map', 'history']) {
            $(name + '-view').classList.toggle(
                'hidden',
                name !== view
            );
        }

        $('shopping-panel').classList.toggle(
            'hidden',
            view === 'history'
        );

        $('input-panel').classList.toggle(
            'hidden',
            view === 'history'
        );

        $('list-modes').classList.toggle(
            'hidden',
            view !== 'list'
        );

        renderAll();
    }

    document.querySelectorAll('[data-view]')
        .forEach(button => {
            button.onclick = () => switchView(button.dataset.view);
        });

    $('view-select').onchange = event => {
        switchView(event.target.value);
    };

    document.querySelectorAll('[data-list-mode]')
        .forEach(button => {
            button.onclick = () => {
                listMode = button.dataset.listMode;

                save(PREFIX + 'listMode', listMode);

                renderAll();
            };
        });

    document.querySelectorAll('[data-map-mode]')
        .forEach(button => {
            button.onclick = () => {
                mapMode = button.dataset.mapMode;
                renderMap();
            };
        });

    $('dark-mode-toggle').onclick = () => {
        const enabled = document.documentElement.classList.toggle(
            'dark-theme'
        );

        localStorage.setItem('darkMode', String(enabled));

        renderMap();
    };

    if (localStorage.getItem('darkMode') === 'true') {
        document.documentElement.classList.add('dark-theme');
    }

    /* =======================================================
       ORIGINAL GROCERY GANG MASCOTS
       ======================================================= */

    function drawTortellini(context) {
        const S = 3;

        const set = (x, y, color) => {
            context.fillStyle = color;
            context.fillRect(x * S, y * S, S, S);
        };

        const gold = '#e5a520';
        const dark = '#c48a0e';
        const eye = '#333';
        const white = '#fff';

        for (let y = 0; y < 30; y++) {
            for (let x = 0; x < 30; x++) {
                const d = (x - 15) ** 2 + (y - 13) ** 2;

                if (d < 130 && d > 20) {
                    set(
                        x,
                        y,
                        (x + y) % 4 === 0 ? dark : gold
                    );
                }
            }
        }

        set(11, 10, eye);
        set(12, 10, eye);
        set(11, 11, eye);

        set(18, 10, eye);
        set(19, 10, eye);
        set(19, 11, eye);

        set(11, 9, white);
        set(18, 9, white);

        set(13, 17, eye);
        set(14, 18, eye);
        set(15, 18, eye);
        set(16, 17, eye);

        for (let i = 0; i < 7; i++) {
            set(i + 1, 27 - i, white);
            set(i + 23, 27 - i, white);
        }

        for (let i = 0; i < 6; i++) {
            set(i + 2, 27 - i, white);
        }

        for (let i = 0; i < 5; i++) {
            set(i + 24, 27 - i, white);
        }

        set(0, 27, white);
        set(1, 26, white);
    }

    function drawIceCream(context) {
        const S = 3;

        const set = (x, y, color) => {
            context.fillStyle = color;
            context.fillRect(x * S, y * S, S, S);
        };

        const pink = '#f0a0c0';
        const darkPink = '#d080a0';

        const brown = '#b07a4a';
        const darkBrown = '#8a5e30';

        const eye = '#333';
        const white = '#fff';
        const red = '#e03030';

        for (let y = 0; y < 30; y++) {
            for (let x = 0; x < 30; x++) {
                if ((x - 15) ** 2 + (y - 9) ** 2 < 100) {
                    set(
                        x,
                        y,
                        (x + y) % 3 === 0
                            ? darkPink
                            : pink
                    );
                }

                if (
                    x > 8 &&
                    x < 22 &&
                    y > 17 &&
                    y < 28 &&
                    (x - 15) * 2.5 + 26 > y &&
                    -(x - 15) * 2.5 + 26 > y
                ) {
                    set(
                        x,
                        y,
                        (x + y) % 2
                            ? brown
                            : darkBrown
                    );
                }
            }
        }

        set(11, 7, eye);
        set(12, 7, eye);
        set(11, 8, eye);

        set(18, 7, eye);
        set(19, 7, eye);
        set(19, 8, eye);

        set(11, 6, white);
        set(18, 6, white);

        set(13, 13, red);
        set(14, 12, red);
        set(15, 12, red);
        set(16, 13, red);

        set(13, 14, red);
        set(14, 14, red);
        set(15, 14, red);
        set(16, 14, red);

        set(14, 11, red);
        set(15, 11, red);
        set(13, 10, white);
        set(14, 10, white);
        set(15, 10, white);
        set(16, 10, white);

        for (let i = 0; i < 7; i++) {
            set(i + 23, i + 2, white);
        }

        for (let i = 0; i < 6; i++) {
            set(i + 24, i + 3, white);
        }

        set(29, 2, white);
        set(28, 3, white);
    }

    /* =======================================================
       STARTUP
       ======================================================= */

    drawTortellini(
        $('tortellini').getContext('2d')
    );

    drawIceCream(
        $('ice-cream').getContext('2d')
    );

    refreshStoreSelector();

    buildModel();

    switchView('list');

    initializeFirebase();

    if (
        CONFIG.firebaseLearningSync &&
        !CONFIG.requireAuthentication
    ) {
        console.warn(
            'Shared learning requires authentication. ' +
            'Using local learning instead.'
        );
    }

})();