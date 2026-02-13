const STORAGE_KEY = "battle-hub-teams";
const TEAM_LIMIT = 6;
const API_BASE = "https://pokeapi.co/api/v2";
const DEFAULT_PAGE_SIZE = 24;
const ITEM_LIMIT = 1200;
const PENDING_TEAM_MEMBER_KEY = "battle-hub-pending-pokemon";
const STAT_LABELS = {
    hp: "HP",
    attack: "Ataque",
    defense: "Defesa",
    "special-attack": "Atq. Especial",
    "special-defense": "Def. Especial",
    speed: "Velocidade",
};
const MOVE_METHOD_LABELS = {
    "level-up": "Ao subir de nível",
    machine: "Máquinas (TM/TR)",
    tutor: "Tutor de golpes",
    egg: "Herde nos ovos",
    other: "Outros métodos",
};
const MOVE_PREVIEW_LIMIT = 24;
const TRANSLATION_ENDPOINT = "https://libretranslate.de/translate";
const META_TEAM_REGISTRY_URL = ""; // Configure com uma fonte externa (ex.: GitHub raw ou Pokepaste)
const META_TEAM_FALLBACK_PATH = "data/meta-teams.json";
const TEAM_REGION_OPTIONS = [
    { value: "kanto", label: "Kanto" },
    { value: "johto", label: "Johto" },
    { value: "hoenn", label: "Hoenn" },
    { value: "sinnoh", label: "Sinnoh" },
    { value: "unova", label: "Unova" },
    { value: "kalos", label: "Kalos" },
    { value: "alola", label: "Alola" },
    { value: "galar", label: "Galar" },
    { value: "hisui", label: "Hisui" },
    { value: "paldea", label: "Paldea" }
];
const STAT_ABBREVIATIONS = {
    hp: "HP",
    atk: "Atk",
    def: "Def",
    spa: "SpA",
    spd: "SpD",
    spe: "Spe",
};
const STAT_ORDER = ["hp", "atk", "def", "spa", "spd", "spe"];
const DEFAULT_IV_VALUE = 31;
const SHOWDOWN_STAT_MAP = {
    hp: "hp",
    health: "hp",
    atk: "atk",
    attack: "atk",
    att: "atk",
    offense: "atk",
    def: "def",
    defense: "def",
    spa: "spa",
    spatk: "spa",
    spattack: "spa",
    spc: "spa",
    spdef: "spd",
    spd: "spd",
    spdefense: "spd",
    spe: "spe",
    speed: "spe",
};

const formatName = (name) =>
    name
        .split("-")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");

const sanitizeText = (value) => value?.trim() ?? "";

const toSlug = (value) =>
    sanitizeText(value)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[^a-z0-9-\s]/g, "")
        .trim()
        .replace(/[\s_]+/g, "-")
        .replace(/-+/g, "-");

const formatSpread = (spread) => {
    if (!spread) {
        return "";
    }
    const parts = [];
    STAT_ORDER.forEach((stat) => {
        const value = Number(spread[stat]);
        if (Number.isFinite(value) && value > 0) {
            parts.push(`${value} ${STAT_ABBREVIATIONS[stat] ?? stat.toUpperCase()}`);
        }
    });
    return parts.join(" / ");
};

const formatIVSpread = (spread) => {
    if (!spread) {
        return "";
    }
    const parts = [];
    STAT_ORDER.forEach((stat) => {
        const value = Number(spread[stat]);
        if (!Number.isFinite(value)) {
            return;
        }
        if (value !== DEFAULT_IV_VALUE) {
            parts.push(`${value} ${STAT_ABBREVIATIONS[stat] ?? stat.toUpperCase()}`);
        }
    });
    return parts.join(" / ");
};

const mergeSpread = (spread) => {
    if (!spread) {
        return null;
    }
    const result = {};
    STAT_ORDER.forEach((stat) => {
        if (stat in spread) {
            result[stat] = Number(spread[stat]);
        }
    });
    return result;
};

class PokeApiClient {
    constructor() {
        this.cache = new Map();
        this.inFlight = new Map();
    }

    async get(url) {
        if (this.cache.has(url)) {
            return this.cache.get(url);
        }
        if (this.inFlight.has(url)) {
            return this.inFlight.get(url);
        }
        const request = fetch(url)
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`Falha ao carregar ${url}`);
                }
                return response.json();
            })
            .then((data) => {
                this.cache.set(url, data);
                this.inFlight.delete(url);
                return data;
            })
            .catch((error) => {
                this.inFlight.delete(url);
                throw error;
            });

        this.inFlight.set(url, request);
        return request;
    }

    async listAllPokemon() {
        const url = `${API_BASE}/pokemon?limit=2000`;
        const data = await this.get(url);
        return data.results
            .map((entry) => {
                const id = Number(entry.url.split("/").filter(Boolean).pop());
                return {
                    id,
                    name: entry.name,
                    displayName: formatName(entry.name),
                    url: entry.url,
                };
            })
            .sort((a, b) => a.id - b.id);
    }

    async getPokemon(nameOrId) {
        return this.get(`${API_BASE}/pokemon/${nameOrId}`);
    }

    async getSpecies(nameOrId) {
        return this.get(`${API_BASE}/pokemon-species/${nameOrId}`);
    }

    async getType(typeName) {
        return this.get(`${API_BASE}/type/${typeName}`);
    }

    async getAbility(nameOrId) {
        return this.get(`${API_BASE}/ability/${nameOrId}`);
    }

    async listTypes() {
        const data = await this.get(`${API_BASE}/type`);
        return data.results
            .filter((entry) => entry.name !== "shadow" && entry.name !== "unknown")
            .map((entry) => entry.name);
    }

    async listItems() {
        if (this.itemsPromise) {
            return this.itemsPromise;
        }
        const request = this.get(`${API_BASE}/item?limit=${ITEM_LIMIT}`).then((data) =>
            data.results.map((entry) => ({
                name: entry.name,
                displayName: formatName(entry.name),
            }))
        );
        this.itemsPromise = request;
        return request;
    }
}

class TypeAnalyzer {
    constructor(api) {
        this.api = api;
        this.typeNames = [];
        this.chart = new Map();
    }

    async init() {
        this.typeNames = await this.api.listTypes();
        await Promise.all(
            this.typeNames.map(async (typeName) => {
                const data = await this.api.getType(typeName);
                const relations = new Map();
                this.typeNames.forEach((attackType) => relations.set(attackType, 1));

                const applyMultiplier = (list, multiplier) => {
                    list.forEach((entry) => {
                        const key = entry.name;
                        if (relations.has(key)) {
                            relations.set(key, relations.get(key) * multiplier);
                        }
                    });
                };

                applyMultiplier(data.damage_relations.double_damage_from, 2);
                applyMultiplier(data.damage_relations.half_damage_from, 0.5);
                data.damage_relations.no_damage_from.forEach((entry) => {
                    const key = entry.name;
                    if (relations.has(key)) {
                        relations.set(key, 0);
                    }
                });

                this.chart.set(typeName, relations);
            })
        );
    }

    computeForTypes(typeNames) {
        const matchup = new Map();
        this.typeNames.forEach((attackType) => {
            let multiplier = 1;
            typeNames.forEach((defenseType) => {
                const row = this.chart.get(defenseType);
                if (!row) {
                    return;
                }
                multiplier *= row.get(attackType) ?? 1;
            });
            matchup.set(attackType, Number(multiplier.toFixed(3)));
        });
        return matchup;
    }

    classifyMatchup(matchup) {
        const groups = {
            immunities: [],
            quadrupleWeak: [],
            doubleWeak: [],
            neutral: [],
            resist: [],
            doubleResist: [],
        };

        matchup.forEach((value, attackType) => {
            if (value === 0) {
                groups.immunities.push(attackType);
            } else if (value >= 4) {
                groups.quadrupleWeak.push(attackType);
            } else if (value >= 2) {
                groups.doubleWeak.push(attackType);
            } else if (value <= 0.25) {
                groups.doubleResist.push(attackType);
            } else if (value <= 0.5) {
                groups.resist.push(attackType);
            } else {
                groups.neutral.push(attackType);
            }
        });
        return groups;
    }

    summarizeTeam(teamSlots) {
        const aggregate = new Map();
        this.typeNames.forEach((type) => {
            aggregate.set(type, {
                weak: [],
                resist: [],
                immune: [],
                neutral: [],
            });
        });

        teamSlots.forEach((slot, index) => {
            if (!slot || !slot.pokemonName || !slot.types?.length) {
                return;
            }
            const matchup = this.computeForTypes(slot.types);
            matchup.forEach((value, attackType) => {
                const bucket = aggregate.get(attackType);
                if (value === 0) {
                    bucket.immune.push(index);
                } else if (value >= 2) {
                    bucket.weak.push({ index, value });
                } else if (value <= 0.5) {
                    bucket.resist.push({ index, value });
                } else {
                    bucket.neutral.push(index);
                }
            });
        });

        return aggregate;
    }
}

class TeamStore {
    load() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                return [];
            }
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
                return [];
            }
            return parsed.map((team) => ({
                ...team,
                meta: team.meta ?? null,
                slots: Array.from({ length: TEAM_LIMIT }, (_, index) => this.normalizeSlot(team.slots?.[index])),
            }));
        } catch (error) {
            console.error("Falha ao ler times salvos", error);
            return [];
        }
    }

    save(teams) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(teams));
    }

    createEmptySlot() {
        return {
            pokemonName: null,
            speciesName: null,
            formName: null,
            displayName: null,
            types: [],
            ability: null,
            item: "",
            moves: Array(4).fill(""),
            evs: null,
            ivs: null,
            nature: null,
            teraType: null,
            role: null,
            notes: "",
        };
    }

    normalizeSlot(slot) {
        if (!slot) {
            return this.createEmptySlot();
        }
        const base = this.createEmptySlot();
        base.pokemonName = slot.pokemonName ?? base.pokemonName;
        base.speciesName = slot.speciesName ?? base.speciesName;
        base.formName = slot.formName ?? base.formName;
        base.displayName = slot.displayName ?? base.displayName;
        base.types = Array.isArray(slot.types) ? [...slot.types] : [];
        base.ability = slot.ability ?? base.ability;
        base.item = sanitizeText(slot.item ?? base.item);
        base.moves = Array.from({ length: 4 }, (_, index) => slot.moves?.[index] ?? "");
        base.evs = slot.evs ? { ...slot.evs } : null;
        base.ivs = slot.ivs ? { ...slot.ivs } : null;
        base.nature = slot.nature ?? null;
        base.teraType = slot.teraType ?? null;
        base.role = slot.role ?? null;
        base.notes = sanitizeText(slot.notes ?? "");
        return base;
    }
}

class StatusBanner {
    constructor(element) {
        this.element = element;
        this.hideTimeout = null;
    }

    show(message, duration = 3000) {
        if (!this.element) {
            return;
        }
        this.element.textContent = message;
        this.element.hidden = false;
        if (this.hideTimeout) {
            clearTimeout(this.hideTimeout);
        }
        if (duration > 0) {
            this.hideTimeout = setTimeout(() => this.hide(), duration);
        }
    }

    hide() {
        if (!this.element) {
            return;
        }
        this.element.hidden = true;
        this.element.textContent = "";
    }
}

class CatalogController {
    constructor({
        listElement,
        template,
        loadMoreButton,
        typeFilter,
        clearButton,
        searchInput,
    }, api, detailView, teamManager, analyzer, banner) {
        this.api = api;
        this.detailView = detailView;
        this.teamManager = teamManager;
        this.analyzer = analyzer;
        this.banner = banner;
        this.elements = {
            list: listElement,
            template,
            loadMore: loadMoreButton,
            typeFilter,
            clearButton,
            searchInput,
        };
        this.index = [];
        this.filteredIndex = [];
        this.rendered = new Set();
        this.pageSize = DEFAULT_PAGE_SIZE;
        this.currentPage = 0;
        this.activeType = "";
        this.typeCache = new Map();
    }

    attachEvents() {
        if (this.elements.loadMore) {
            this.elements.loadMore.addEventListener("click", () => this.renderNextPage());
        }
        if (this.elements.typeFilter) {
            this.elements.typeFilter.addEventListener("change", async (event) => {
                this.activeType = event.target.value;
                await this.applyFilters();
            });
        }
        if (this.elements.clearButton) {
            this.elements.clearButton.addEventListener("click", async () => {
                this.elements.searchInput.value = "";
                this.activeType = "";
                this.elements.typeFilter.value = "";
                await this.applyFilters();
            });
        }
    }

    async init(index, typeNames) {
        this.index = index;
        this.typeNames = typeNames;
        this.filteredIndex = [...this.index];
        this.populateTypeFilter();
        this.attachEvents();
        await this.renderNextPage();
    }

    populateTypeFilter() {
        if (!this.elements.typeFilter) {
            return;
        }
        const fragment = document.createDocumentFragment();
        this.typeNames.forEach((typeName) => {
            const option = document.createElement("option");
            option.value = typeName;
            option.textContent = formatName(typeName);
            fragment.appendChild(option);
        });
        this.elements.typeFilter.appendChild(fragment);
    }

    async renderNextPage(forceReset = false) {
        if (forceReset) {
            this.currentPage = 0;
            this.rendered.clear();
            this.elements.list.innerHTML = "";
        }
        const start = this.currentPage * this.pageSize;
        const end = start + this.pageSize;
        const batch = this.filteredIndex.slice(start, end);
        if (!batch.length) {
            if (this.elements.loadMore) {
                this.elements.loadMore.hidden = true;
            }
            return;
        }

        const pending = batch.filter((entry) => !this.rendered.has(entry.name));
        if (pending.length) {
            const fragment = document.createDocumentFragment();
            const results = await Promise.all(
                pending.map(async (entry) => {
                    try {
                        const pokemon = await this.api.getPokemon(entry.name);
                        return { entry, pokemon };
                    } catch (error) {
                        console.error("Erro ao carregar Pokémon", entry.name, error);
                        this.banner.show(`Não foi possível carregar ${formatName(entry.name)}.`);
                        return null;
                    }
                })
            );
            results
                .filter(Boolean)
                .forEach(({ entry, pokemon }) => {
                    const card = this.createCard(pokemon);
                    fragment.appendChild(card);
                    this.rendered.add(entry.name);
                });
            this.elements.list.appendChild(fragment);
        }
        this.currentPage += 1;
        if (this.elements.loadMore) {
            this.elements.loadMore.hidden = this.currentPage * this.pageSize >= this.filteredIndex.length;
        }
    }

    createCard(pokemon) {
        const { template } = this.elements;
        const node = template.content.firstElementChild.cloneNode(true);
        node.dataset.id = pokemon.id;
        const sprite = node.querySelector(".catalog-card__sprite");
        const nameEl = node.querySelector(".catalog-card__name");
        const numberEl = node.querySelector(".catalog-card__number");
        const typesEl = node.querySelector(".catalog-card__types");
        const metaBase = node.querySelector(".meta-base");
        const addButton = node.querySelector(".meta-add");

        sprite.style.backgroundImage = `url(https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${pokemon.id}.png)`;
        nameEl.textContent = formatName(pokemon.name);
        numberEl.textContent = `Nº ${pokemon.id.toString().padStart(4, "0")}`;
        typesEl.innerHTML = "";
        pokemon.types.forEach(({ type }) => {
            const badge = document.createElement("span");
            badge.className = "type-badge";
            badge.dataset.type = type.name;
            badge.textContent = formatName(type.name);
            typesEl.appendChild(badge);
        });
        const total = pokemon.stats.reduce((sum, stat) => sum + stat.base_stat, 0);
        metaBase.textContent = `BST ${total}`;
        if (this.teamManager) {
            addButton.addEventListener("click", () => {
                this.teamManager.addPokemonToActiveTeam(pokemon.name);
            });
        } else if (addButton) {
            addButton.textContent = "Enviar para o Team Builder";
            addButton.addEventListener("click", (event) => {
                event.stopPropagation();
                try {
                    sessionStorage.setItem(PENDING_TEAM_MEMBER_KEY, pokemon.name);
                } catch (storageError) {
                    console.warn("Não foi possível preparar o envio para o Team Builder", storageError);
                }
                window.location.href = "team.html";
            });
        }
        node.addEventListener("click", (event) => {
            if (event.target.closest("button")) {
                return;
            }
            if (this.detailView) {
                this.detailView.renderPokemon(pokemon.name);
            }
        });
        return node;
    }

    async applyFilters() {
        const query = this.elements.searchInput ? sanitizeText(this.elements.searchInput.value).toLowerCase() : "";
        let dataset = [...this.index];
        if (this.activeType) {
            const names = await this.fetchTypeMembers(this.activeType);
            dataset = dataset.filter((entry) => names.has(entry.name));
        }
        if (query) {
            dataset = dataset.filter((entry) => {
                return (
                    entry.name.includes(query) ||
                    entry.displayName.toLowerCase().includes(query) ||
                    entry.id.toString() === query
                );
            });
        }
        this.filteredIndex = dataset;
        await this.renderNextPage(true);
    }

    async fetchTypeMembers(typeName) {
        if (this.typeCache.has(typeName)) {
            return this.typeCache.get(typeName);
        }
        const data = await this.api.getType(typeName);
        const set = new Set(data.pokemon.map((entry) => entry.pokemon.name));
        this.typeCache.set(typeName, set);
        return set;
    }
}

class DetailView {
    constructor(container, api, analyzer, banner) {
        this.container = container;
        this.api = api;
        this.analyzer = analyzer;
        this.banner = banner;
        this.current = null;
        this.translationCache = new Map();
    }

    async renderPokemon(name) {
        try {
            const pokemon = await this.api.getPokemon(name);
            const species = await this.api.getSpecies(pokemon.species.name);
            this.current = pokemon.name;
            this.container.removeAttribute("data-empty");
            this.container.innerHTML = "";
            const wrapper = document.createElement("div");
            wrapper.className = "detail__wrapper";

            wrapper.appendChild(this.renderProfile(pokemon));
            const abilitiesSection = await this.renderAbilities(pokemon);
            if (abilitiesSection) {
                wrapper.appendChild(abilitiesSection);
            }
            const movesSection = this.renderMoves(pokemon);
            if (movesSection) {
                wrapper.appendChild(movesSection);
            }
            const flavorSection = await this.renderFlavor(species, pokemon);
            if (flavorSection) {
                wrapper.appendChild(flavorSection);
            }

            this.container.appendChild(wrapper);
        } catch (error) {
            console.error("Não foi possível renderizar detalhes", error);
            this.banner.show("Erro ao carregar detalhes do Pokémon.");
        }
    }

    renderProfile(pokemon) {
        const section = document.createElement("section");
        section.className = "detail__profile";

        const media = document.createElement("div");
        media.className = "detail__media";
        const sprite = document.createElement("img");
        sprite.src = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${pokemon.id}.png`;
        sprite.alt = formatName(pokemon.name);
        sprite.loading = "lazy";
        media.appendChild(sprite);

        const main = document.createElement("div");
        main.className = "detail__main";

        const heading = document.createElement("div");
        heading.className = "detail__heading";
        const dex = document.createElement("span");
        dex.className = "detail__dex";
        dex.textContent = `Nº ${pokemon.id.toString().padStart(4, "0")}`;
        const name = document.createElement("h3");
        name.className = "detail__name";
        name.textContent = formatName(pokemon.name);
        const typeRow = document.createElement("div");
        typeRow.className = "detail__types";
        pokemon.types.forEach(({ type }) => {
            const badge = document.createElement("span");
            badge.className = "type-badge";
            badge.dataset.type = type.name;
            badge.textContent = formatName(type.name);
            typeRow.appendChild(badge);
        });
        heading.append(dex, name, typeRow);

        const metrics = document.createElement("div");
        metrics.className = "detail__metrics";
        metrics.appendChild(this.createMetric("Altura", this.formatHeight(pokemon.height)));
        metrics.appendChild(this.createMetric("Peso", this.formatWeight(pokemon.weight)));
        metrics.appendChild(this.createMetric("Base Total", this.calculateBaseTotal(pokemon.stats).toString()));

        const stats = document.createElement("div");
        stats.className = "detail__stats";
        pokemon.stats.forEach((stat) => {
            const row = document.createElement("div");
            row.className = "detail__stats-row";

            const label = document.createElement("span");
            label.className = "detail__stats-label";
            label.textContent = STAT_LABELS[stat.stat.name] ?? formatName(stat.stat.name);

            const bar = document.createElement("div");
            bar.className = "detail__stats-bar";
            const fill = document.createElement("span");
            const ratio = Math.min(255, stat.base_stat) / 255;
            fill.style.width = `${Math.max(0.18, ratio) * 100}%`;
            bar.appendChild(fill);

            const value = document.createElement("span");
            value.className = "detail__stats-value";
            value.textContent = stat.base_stat;

            row.append(label, bar, value);
            stats.appendChild(row);
        });

        main.append(heading, metrics, stats);
        section.append(media, main);
        return section;
    }

    async renderAbilities(pokemon) {
        if (!pokemon.abilities.length) {
            return null;
        }
        const section = document.createElement("section");
        section.className = "detail__panel";
        section.appendChild(this.createPanelHeader("Habilidades", "Efeito em combate"));

        const grid = document.createElement("div");
        grid.className = "detail__ability-grid";

        const abilities = await Promise.all(
            pokemon.abilities.map(async (entry) => {
                try {
                    const abilityData = await this.api.getAbility(entry.ability.name);
                    const effectEntry =
                        abilityData.effect_entries.find((item) => item.language.name === "en") ??
                        abilityData.effect_entries[0];
                    let effectText = effectEntry?.short_effect ?? effectEntry?.effect ?? "";
                    if (effectText && abilityData.effect_chance) {
                        effectText = effectText.replace(/\$effect_chance/g, abilityData.effect_chance);
                    }
                    effectText = effectText.replace(/\n|\f/g, " ").trim();
                    const translated = await this.translateToPortuguese(effectText);
                    return {
                        name: formatName(abilityData.name),
                        isHidden: entry.is_hidden,
                        text: translated || effectText || "Descrição indisponível.",
                    };
                } catch (error) {
                    console.warn("Erro ao detalhar habilidade", entry.ability.name, error);
                    return {
                        name: formatName(entry.ability.name),
                        isHidden: entry.is_hidden,
                        text: "Não foi possível carregar os detalhes desta habilidade.",
                    };
                }
            })
        );

        abilities.forEach((ability) => {
            const card = document.createElement("article");
            card.className = "detail__ability-card";
            const title = document.createElement("h5");
            title.textContent = ability.name;
            if (ability.isHidden) {
                const badge = document.createElement("span");
                badge.className = "badge-hidden";
                badge.textContent = "Oculta";
                title.appendChild(badge);
            }
            const description = document.createElement("p");
            description.textContent = ability.text;
            card.append(title, description);
            grid.appendChild(card);
        });

        section.appendChild(grid);
        return section;
    }

    renderMoves(pokemon) {
        if (!pokemon.moves.length) {
            return null;
        }
        const section = document.createElement("section");
        section.className = "detail__panel";
        section.appendChild(this.createPanelHeader("Golpes", "Organizados por método de aprendizado"));

        const moveset = document.createElement("div");
        moveset.className = "detail__moveset";

        const groups = this.groupMovesByMethod(pokemon.moves);
        const sortedGroups = this.sortMoveGroups([...groups.entries()]);

        sortedGroups.forEach(([method, moves], index) => {
            const details = document.createElement("details");
            details.open = index === 0;
            const summary = document.createElement("summary");
            summary.textContent = `${MOVE_METHOD_LABELS[method] ?? MOVE_METHOD_LABELS.other} (${moves.size})`;
            details.appendChild(summary);

            const grid = document.createElement("div");
            grid.className = "detail__moves-grid";

            const list = Array.from(moves).sort((a, b) => a.localeCompare(b));
            list.slice(0, MOVE_PREVIEW_LIMIT).forEach((move) => {
                const chip = document.createElement("span");
                chip.className = "chip";
                chip.textContent = formatName(move);
                grid.appendChild(chip);
            });
            if (list.length > MOVE_PREVIEW_LIMIT) {
                const remaining = document.createElement("span");
                remaining.className = "chip chip--muted";
                remaining.textContent = `+${list.length - MOVE_PREVIEW_LIMIT} golpes`;
                grid.appendChild(remaining);
            }

            details.appendChild(grid);
            moveset.appendChild(details);
        });

        section.appendChild(moveset);
        return section;
    }

    async renderFlavor(species, pokemon) {
        const entry = [...(species.flavor_text_entries ?? [])]
            .reverse()
            .find((text) => text.language.name === "en");
        const rawText = entry?.flavor_text?.replace(/\f/g, " ").replace(/[\n\r]+/g, " ").trim() ?? "";
        const translated = await this.translateToPortuguese(rawText);
        const paragraphText = translated || rawText;
        if (!paragraphText) {
            return null;
        }
        const section = document.createElement("section");
        section.className = "detail__panel";
        section.appendChild(this.createPanelHeader("Descrição Pokédex", "Trecho oficial traduzido"));
        const paragraph = document.createElement("p");
        paragraph.className = "detail__description";
        paragraph.textContent = paragraphText;
        section.appendChild(paragraph);
        return section;
    }

    createMetric(label, value) {
        const metric = document.createElement("div");
        metric.className = "detail__metric";
        const span = document.createElement("span");
        span.textContent = label;
        const strong = document.createElement("strong");
        strong.textContent = value;
        metric.append(span, strong);
        return metric;
    }

    calculateBaseTotal(stats) {
        return stats.reduce((total, stat) => total + stat.base_stat, 0);
    }

    formatHeight(heightDecimeters) {
        const meters = heightDecimeters / 10;
        return `${meters.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m`;
    }

    formatWeight(weightHectograms) {
        const kilograms = weightHectograms / 10;
        return `${kilograms.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
    }

    createPanelHeader(title, subtitle = "") {
        const header = document.createElement("div");
        header.className = "detail__panel-header";
        const heading = document.createElement("h4");
        heading.className = "detail__panel-title";
        heading.textContent = title;
        header.appendChild(heading);
        if (subtitle) {
            const sub = document.createElement("p");
            sub.className = "detail__panel-subtitle";
            sub.textContent = subtitle;
            header.appendChild(sub);
        }
        return header;
    }

    groupMovesByMethod(moves) {
        const groups = new Map();
        moves.forEach((entry) => {
            const methods = entry.version_group_details
                ?.map((detail) => detail.move_learn_method?.name)
                .filter(Boolean);
            const fallback = !methods?.length;
            (fallback ? ["other"] : methods).forEach((method) => {
                if (!groups.has(method)) {
                    groups.set(method, new Set());
                }
                groups.get(method).add(entry.move.name);
            });
        });
        return groups;
    }

    sortMoveGroups(groups) {
        const order = ["level-up", "machine", "tutor", "egg", "other"];
        return groups.sort(([methodA], [methodB]) => {
            const indexA = order.indexOf(methodA);
            const indexB = order.indexOf(methodB);
            if (indexA === -1 && indexB === -1) {
                return methodA.localeCompare(methodB);
            }
            if (indexA === -1) {
                return 1;
            }
            if (indexB === -1) {
                return -1;
            }
            return indexA - indexB;
        });
    }

    async translateToPortuguese(text) {
        const content = sanitizeText(text);
        if (!content) {
            return "";
        }
        const cacheKey = content.toLowerCase();
        if (this.translationCache.has(cacheKey)) {
            return this.translationCache.get(cacheKey);
        }
        try {
            const response = await fetch(TRANSLATION_ENDPOINT, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    q: content,
                    source: "en",
                    target: "pt",
                    format: "text",
                }),
            });
            if (!response.ok) {
                throw new Error(`Falha na tradução: ${response.status}`);
            }
            const data = await response.json();
            const translated = sanitizeText(data.translatedText);
            if (translated) {
                this.translationCache.set(cacheKey, translated);
                return translated;
            }
        } catch (error) {
            console.warn("Tradução indisponível", error);
        }
        return content;
    }
}

class SuggestionDropdown {
    constructor(input, container, fetchOptions, onSelect) {
        this.input = input;
        this.container = container;
        this.fetchOptions = fetchOptions;
        this.onSelect = onSelect;
        this.currentOptions = [];
        this.activeIndex = -1;
        this.bindEvents();
    }

    bindEvents() {
        this.input.addEventListener("input", () => this.onInput());
        this.input.addEventListener("focus", () => this.onInput());
        this.input.addEventListener("keydown", (event) => this.onKeyDown(event));
        document.addEventListener("click", (event) => {
            if (!this.container.contains(event.target) && event.target !== this.input) {
                this.hide();
            }
        });
        this.container.addEventListener("click", (event) => {
            const item = event.target.closest(".suggestion-item");
            if (!item) {
                return;
            }
            const value = item.dataset.value;
            this.select(value, item.dataset.label ?? value);
        });
    }

    async onInput() {
        const query = sanitizeText(this.input.value);
        if (!query) {
            this.hide();
            return;
        }
        try {
            const options = await this.fetchOptions(query);
            this.currentOptions = options;
            this.render(options);
        } catch (error) {
            console.error("Autocomplete falhou", error);
        }
    }

    render(options) {
        if (!options.length) {
            this.hide();
            return;
        }
        this.container.innerHTML = "";
        const fragment = document.createDocumentFragment();
        options.slice(0, 12).forEach((option, index) => {
            const div = document.createElement("div");
            div.className = "suggestion-item";
            div.dataset.value = option.value ?? option.name;
            div.dataset.label = option.label ?? option.displayName ?? formatName(option.name ?? option.value ?? "");
            div.tabIndex = 0;
            div.textContent = option.label ?? option.displayName ?? formatName(option.name ?? option.value ?? "");
            if (option.meta) {
                const meta = document.createElement("small");
                meta.textContent = option.meta;
                div.appendChild(meta);
            }
            fragment.appendChild(div);
            if (index === 0) {
                this.activeIndex = 0;
                div.classList.add("is-active");
            }
        });
        this.container.appendChild(fragment);
        this.container.hidden = false;
    }

    onKeyDown(event) {
        if (this.container.hidden) {
            return;
        }
        if (event.key === "ArrowDown") {
            event.preventDefault();
            this.move(1);
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            this.move(-1);
        } else if (event.key === "Enter") {
            event.preventDefault();
            const item = this.container.querySelectorAll(".suggestion-item")[this.activeIndex];
            if (item) {
                const value = item.dataset.value;
                this.select(value, item.dataset.label ?? value);
            }
        } else if (event.key === "Escape") {
            this.hide();
        }
    }

    move(delta) {
        const items = this.container.querySelectorAll(".suggestion-item");
        if (!items.length) {
            return;
        }
        this.activeIndex = (this.activeIndex + delta + items.length) % items.length;
        items.forEach((item) => item.classList.remove("is-active"));
        const active = items[this.activeIndex];
        active.classList.add("is-active");
        active.scrollIntoView({ block: "nearest" });
    }

    select(value, label) {
        this.input.value = label;
        this.hide();
        this.onSelect(value, label);
    }

    hide() {
        this.currentOptions = [];
        this.container.hidden = true;
        this.container.innerHTML = "";
    }
}

class MetaTeamService {
    constructor({ registryUrl, fallbackPath }) {
        this.registryUrl = sanitizeText(registryUrl);
        this.fallbackPath = fallbackPath;
        this.datasetPromise = null;
    }

    async loadDataset() {
        if (this.datasetPromise) {
            return this.datasetPromise;
        }
        this.datasetPromise = this.resolveDataset();
        return this.datasetPromise;
    }

    async resolveDataset() {
        const sources = [];
        if (this.registryUrl) {
            sources.push(this.fetchJson(this.registryUrl));
        }
        if (this.fallbackPath) {
            sources.push(
                this.fetchJson(this.fallbackPath).catch((fallbackError) => {
                    console.warn("Falha ao carregar dataset local de fallback", fallbackError);
                    return { teams: [] };
                })
            );
        }
        for (const loader of sources) {
            try {
                const data = await loader;
                if (Array.isArray(data?.teams) && data.teams.length) {
                    return data;
                }
            } catch (error) {
                console.warn("Fonte de times indisponível", error);
            }
        }
        return { teams: [] };
    }

    async fetchJson(url) {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) {
            throw new Error(`Falha ao carregar ${url}`);
        }
        return response.json();
    }

    async generateTeam({ mode, format, region, style }) {
        const dataset = await this.loadDataset();
        const teams = Array.isArray(dataset?.teams) ? dataset.teams : [];
        const normalizedFormat = format ?? "singles";
        const normalizedMode = mode ?? "random";
        let candidates = teams.filter((team) => (team.format ?? "singles") === normalizedFormat);

        if (normalizedMode === "regional") {
            const regionValue = sanitizeText(region) || TEAM_REGION_OPTIONS[0]?.value || "kanto";
            candidates = candidates.filter((team) => team.mode === "regional" && sanitizeText(team.region) === regionValue);
        } else if (normalizedMode === "random") {
            // mantém todos os candidatos do formato selecionado
        } else {
            candidates = candidates.filter((team) => team.mode === normalizedMode);
        }

        const normalizedStyle = sanitizeText(style);
        if (normalizedStyle && normalizedStyle !== "auto") {
            const styled = candidates.filter((team) => sanitizeText(team.style) === normalizedStyle);
            if (styled.length) {
                candidates = styled;
            }
        }

        if (!candidates.length) {
            throw new Error("Nenhum time meta encontrado para os filtros selecionados.");
        }
        const choice = candidates[Math.floor(Math.random() * candidates.length)];
        return this.normalizeTeam(choice);
    }

    normalizeTeam(raw) {
        const slots = Array.from({ length: TEAM_LIMIT }, (_, index) => {
            const slot = raw?.slots?.[index];
            return slot ? this.normalizeSlot(slot) : null;
        });
        return {
            id: raw?.id ?? null,
            name: raw?.name ?? "Time Meta",
            mode: raw?.mode ?? "random",
            format: raw?.format ?? "singles",
            region: raw?.region ?? null,
            style: raw?.style ?? null,
            source: raw?.source ?? null,
            notes: raw?.notes ?? null,
            slots,
        };
    }

    normalizeSlot(slot) {
        const species = toSlug(slot.species ?? slot.pokemon ?? "");
        const ability = slot.ability ? toSlug(slot.ability) : null;
        const nature = slot.nature ? toSlug(slot.nature) : null;
        const teraType = slot.teraType ? toSlug(slot.teraType) : null;
        const itemSlug = slot.item ? toSlug(slot.item) : null;
        const itemDisplay = itemSlug ? formatName(itemSlug) : sanitizeText(slot.item ?? "");
        const moves = Array.from({ length: 4 }, (_, index) => {
            const move = slot.moves?.[index];
            if (!move) {
                return "";
            }
            return formatName(toSlug(move));
        });
        return {
            species,
            ability,
            nature,
            teraType,
            item: itemDisplay,
            moves,
            evs: mergeSpread(slot.evs),
            ivs: mergeSpread(slot.ivs),
            role: slot.role ? sanitizeText(slot.role) : null,
            notes: slot.notes ? sanitizeText(slot.notes) : null,
        };
    }
}

class ShowdownImporter {
    static parseTeam(rawText) {
        const normalized = typeof rawText === "string" ? rawText.replace(/\r\n?/g, "\n").trim() : "";
        if (!normalized) {
            return { name: null, format: null, slots: [] };
        }
        const lines = normalized.split("\n");
        const blocks = [];
        const meta = { name: null, format: null };
        let current = [];
        lines.forEach((line) => {
            const trimmed = line.trim();
            if (!trimmed) {
                if (current.length) {
                    blocks.push(current);
                    current = [];
                }
                return;
            }
            if (/^Format:/i.test(trimmed)) {
                if (!meta.format) {
                    meta.format = sanitizeText(trimmed.replace(/^Format:\s*/i, ""));
                }
                return;
            }
            if (/^Team:/i.test(trimmed)) {
                if (!meta.name) {
                    meta.name = sanitizeText(trimmed.replace(/^Team:\s*/i, ""));
                }
                return;
            }
            const sectionMatch = trimmed.match(/^===\s*(.+?)\s*===$/);
            if (sectionMatch && !meta.name) {
                meta.name = sanitizeText(sectionMatch[1]);
                return;
            }
            current.push(trimmed);
        });
        if (current.length) {
            blocks.push(current);
        }
        const slots = [];
        for (const block of blocks) {
            if (slots.length >= TEAM_LIMIT) {
                break;
            }
            const slot = this.parseSet(block);
            if (slot) {
                slots.push(slot);
            }
        }
        return { name: meta.name, format: meta.format, slots };
    }

    static parseSet(lines) {
        const working = [...lines];
        while (working.length && this.isMetadataLine(working[0])) {
            working.shift();
        }
        if (!working.length) {
            return null;
        }
        const header = working.shift();
        const headerMatch = header.match(/^(.*?)(?:\s*@\s*(.+))?$/);
        if (!headerMatch) {
            return null;
        }
        let lead = sanitizeText(headerMatch[1]);
        const itemRaw = headerMatch[2] ? sanitizeText(headerMatch[2]) : "";
        if (!lead) {
            return null;
        }
        const speciesRaw = this.extractSpecies(lead);
        if (!speciesRaw) {
            return null;
        }
        const slot = {
            species: toSlug(speciesRaw),
            item: itemRaw || null,
            ability: null,
            nature: null,
            teraType: null,
            evs: null,
            ivs: null,
            moves: [],
            notes: null,
        };

        working.forEach((line) => {
            if (/^Ability:/i.test(line)) {
                const value = sanitizeText(line.replace(/^Ability:\s*/i, ""));
                if (value && value.toLowerCase() !== "none") {
                    slot.ability = toSlug(value);
                }
                return;
            }
            if (/^Item:/i.test(line) && !slot.item) {
                const value = sanitizeText(line.replace(/^Item:\s*/i, ""));
                if (value && value.toLowerCase() !== "none") {
                    slot.item = value;
                }
                return;
            }
            if (/^(Tera Type|Terastallize Type):/i.test(line)) {
                const value = sanitizeText(line.replace(/^(Tera Type|Terastallize Type):\s*/i, ""));
                slot.teraType = value ? toSlug(value) : null;
                return;
            }
            if (/^EVs:/i.test(line)) {
                const value = line.replace(/^EVs:\s*/i, "");
                slot.evs = this.parseEVs(value);
                return;
            }
            if (/^IVs:/i.test(line)) {
                const value = line.replace(/^IVs:\s*/i, "");
                slot.ivs = this.parseIVs(value);
                return;
            }
            const natureMatch = line.match(/^([A-Za-z]+)\s+Nature$/i);
            if (natureMatch) {
                slot.nature = toSlug(natureMatch[1]);
                return;
            }
            if (/^-/.test(line)) {
                const move = sanitizeText(line.replace(/^-+\s*/, ""));
                if (move) {
                    slot.moves.push(move);
                }
                return;
            }
        });

        slot.moves = slot.moves.slice(0, 4);
        while (slot.moves.length < 4) {
            slot.moves.push("");
        }
        return slot;
    }

    static isMetadataLine(line) {
        return /^Format:/i.test(line) || /^Tier:/i.test(line) || /^===/.test(line);
    }

    static extractSpecies(value) {
        if (!value) {
            return null;
        }
        let result = value.trim();
        result = result.replace(/\s*\((M|F)\)$/i, "");
        const nicknameMatch = result.match(/^(.*)\(([^)]+)\)$/);
        if (nicknameMatch) {
            const before = sanitizeText(nicknameMatch[1]);
            const inside = sanitizeText(nicknameMatch[2]);
            if (inside && !/^[MF]$/i.test(inside)) {
                result = inside;
            } else if (before) {
                result = before;
            }
        }
        result = result.replace(/\s*\((M|F)\)$/i, "");
        return sanitizeText(result);
    }

    static parseEVs(raw) {
        if (!raw) {
            return null;
        }
        const spread = {};
        raw.split("/").forEach((segment) => {
            const match = segment.trim().match(/^(\d+)\s*([A-Za-z]+)/);
            if (!match) {
                return;
            }
            const stat = this.resolveStat(match[2]);
            const value = Number(match[1]);
            if (!stat || !Number.isFinite(value) || value <= 0) {
                return;
            }
            spread[stat] = value;
        });
        return Object.keys(spread).length ? spread : null;
    }

    static parseIVs(raw) {
        if (!raw) {
            return null;
        }
        const spread = {};
        raw.split("/").forEach((segment) => {
            const match = segment.trim().match(/^(\d+)\s*([A-Za-z]+)/);
            if (!match) {
                return;
            }
            const stat = this.resolveStat(match[2]);
            const value = Number(match[1]);
            if (!stat || !Number.isFinite(value) || value === DEFAULT_IV_VALUE) {
                return;
            }
            spread[stat] = value;
        });
        return Object.keys(spread).length ? spread : null;
    }

    static resolveStat(token) {
        const key = token.toLowerCase().replace(/[^a-z]/g, "");
        return SHOWDOWN_STAT_MAP[key] ?? null;
    }
}

class TeamGeneratorController {
    constructor(form, teamManager, metaService, banner) {
        this.form = form;
        this.teamManager = teamManager;
        this.metaService = metaService;
        this.banner = banner;
        this.modeSelect = form.elements.mode;
        this.formatSelect = form.elements.format;
        this.styleSelect = form.elements.style;
        this.regionWrapper = form.querySelector("[data-region]");
        this.regionSelect = form.querySelector("select[name=\"region\"]");
        this.submitButton = form.querySelector(".team-generator__submit");
        this.populateRegions();
        this.syncRegionVisibility();
        this.attachEvents();
    }

    populateRegions() {
        if (!this.regionSelect) {
            return;
        }
        this.regionSelect.innerHTML = "";
        const fragment = document.createDocumentFragment();
        TEAM_REGION_OPTIONS.forEach((region) => {
            const option = document.createElement("option");
            option.value = region.value;
            option.textContent = region.label;
            fragment.appendChild(option);
        });
        this.regionSelect.appendChild(fragment);
        if (TEAM_REGION_OPTIONS.length) {
            this.regionSelect.value = TEAM_REGION_OPTIONS[0].value;
        }
    }

    attachEvents() {
        if (this.modeSelect) {
            this.modeSelect.addEventListener("change", () => this.syncRegionVisibility());
        }
        this.form.addEventListener("submit", (event) => this.handleSubmit(event));
    }

    syncRegionVisibility() {
        if (!this.modeSelect || !this.regionWrapper) {
            return;
        }
        const shouldShowRegion = this.modeSelect.value === "regional";
        this.regionWrapper.hidden = !shouldShowRegion;
        if (shouldShowRegion && this.regionSelect && !this.regionSelect.value && TEAM_REGION_OPTIONS.length) {
            this.regionSelect.value = TEAM_REGION_OPTIONS[0].value;
        }
    }

    async handleSubmit(event) {
        event.preventDefault();
        const mode = this.modeSelect?.value ?? "random";
        const format = this.formatSelect?.value ?? "singles";
        const region = this.regionSelect?.value ?? null;
        const style = this.styleSelect?.value ?? "auto";
        try {
            this.form.classList.add("is-loading");
            const generated = await this.metaService.generateTeam({ mode, format, region, style });
            await this.teamManager.applyGeneratedTeam(generated);
            const sourceLabel = generated.source ? ` (fonte: ${generated.source})` : "";
            this.banner.show(`Time importado com sucesso${sourceLabel}.`, 4500);
        } catch (error) {
            console.error("Falha ao gerar time meta", error);
            this.banner.show("Não foi possível carregar um time meta agora. Ajuste a fonte externa e tente novamente.", 5000);
        } finally {
            this.form.classList.remove("is-loading");
        }
    }
}

class TeamManager {
    constructor(container, templates, api, analyzer, store, analyticsView, banner, pokemonIndex, detailView = null) {
        this.container = container;
        this.templates = templates;
        this.api = api;
        this.analyzer = analyzer;
        this.store = store;
        this.analyticsView = analyticsView;
        this.banner = banner;
        this.pokemonIndex = pokemonIndex;
        this.teams = [];
        this.activeTeamId = null;
        this.itemList = null;
        this.detailView = detailView;
    }

    async init() {
        this.teams = this.store.load();
        if (!this.teams.length) {
            const team = this.createTeamSkeleton();
            team.name = "Time 1";
            this.teams.push(team);
            this.store.save(this.teams);
        }
        this.activeTeamId = this.teams[0].id;
        this.renderTabs();
        await this.renderActiveTeam();
    }

    getActiveTeam() {
        return this.teams.find((team) => team.id === this.activeTeamId);
    }

    createTeamSkeleton() {
        const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `team-${Date.now()}`;
        return {
            id,
            name: `Time ${this.teams.length + 1}`,
            meta: null,
            slots: Array.from({ length: TEAM_LIMIT }, () => this.store.createEmptySlot()),
        };
    }

    renderTabs() {
        const tablist = document.getElementById("team-tabs");
        tablist.innerHTML = "";
        this.teams.forEach((team, index) => {
            const button = document.createElement("button");
            button.className = "team-tab";
            button.type = "button";
            button.textContent = team.name;
            button.setAttribute("role", "tab");
            button.dataset.id = team.id;
            button.ariaSelected = team.id === this.activeTeamId ? "true" : "false";
            button.tabIndex = team.id === this.activeTeamId ? 0 : -1;
            button.addEventListener("click", async () => {
                this.activeTeamId = team.id;
                this.renderTabs();
                await this.renderActiveTeam();
            });
            tablist.appendChild(button);
            if (team.id === this.activeTeamId) {
                button.classList.add("is-active");
            }
            if (!team.nameEditable) {
                button.addEventListener("dblclick", () => this.renameTeam(team.id, button));
            }
        });
        const duplicateBtn = document.getElementById("duplicate-team");
        const deleteBtn = document.getElementById("delete-team");
        const clearBtn = document.getElementById("clear-team");
        duplicateBtn.disabled = this.teams.length === 0;
        deleteBtn.disabled = this.teams.length <= 1;
        duplicateBtn.onclick = () => this.duplicateActiveTeam();
        deleteBtn.onclick = () => this.deleteActiveTeam();
        if (clearBtn) {
            clearBtn.disabled = this.teams.length === 0;
            clearBtn.onclick = async () => {
                await this.clearActiveTeam();
            };
        }
        document.getElementById("new-team").onclick = () => this.createTeam();
    }

    async renderActiveTeam() {
        const team = this.getActiveTeam();
        if (!team) {
            return;
        }
        this.container.innerHTML = "";
        const fragment = document.createDocumentFragment();
        for (let slotIndex = 0; slotIndex < TEAM_LIMIT; slotIndex += 1) {
            const slotData = team.slots[slotIndex];
            const node = await this.createSlot(slotIndex, slotData);
            fragment.appendChild(node);
        }
        this.container.appendChild(fragment);
        if (this.analyticsView) {
            this.analyticsView.render(team, this.analyzer);
        }
        if (this.detailView && !this.detailView.current) {
            const firstFilled = team.slots.find((slot) => slot?.pokemonName);
            if (firstFilled?.pokemonName) {
                this.detailView.renderPokemon(firstFilled.pokemonName);
            }
        }
    }

    async createSlot(slotIndex, slotData) {
        const node = this.templates.slot.content.firstElementChild.cloneNode(true);
        node.dataset.slot = slotIndex;
        node.querySelector(".team-slot__title").textContent = `Slot ${slotIndex + 1}`;
        const removeBtn = node.querySelector(".team-slot__remove");
        removeBtn.addEventListener("click", () => this.clearSlot(slotIndex));
        this.updateBuildSummary(node, slotData ?? null);
        const pokemonSelect = node.querySelector(".team-slot__pokemon");
        this.populatePokemonSelect(pokemonSelect, slotData?.pokemonName);
        pokemonSelect.addEventListener("change", async (event) => {
            const selected = event.target.value;
            await this.handlePokemonSelection(slotIndex, selected, node);
        });

        const formSelect = node.querySelector(".team-slot__form");
        formSelect.addEventListener("change", async (event) => {
            const selected = event.target.value;
            await this.handleFormSelection(slotIndex, selected, node);
        });

        const abilitySelect = node.querySelector(".team-slot__ability");
        abilitySelect.addEventListener("change", (event) => {
            const value = event.target.value || null;
            slotData.ability = value;
            this.persist();
        });

        const itemInput = node.querySelector(".team-slot__item");
        const itemSuggestions = node.querySelector('.suggestions[data-kind="item"]');
        new SuggestionDropdown(
            itemInput,
            itemSuggestions,
            async (query) => this.filterItems(query),
            (value, label) => {
                const team = this.getActiveTeam();
                team.slots[slotIndex].item = label;
                this.persist();
            }
        );
        itemInput.addEventListener("blur", () => {
            const team = this.getActiveTeam();
            team.slots[slotIndex].item = sanitizeText(itemInput.value);
            this.persist();
        });

        const movesGrid = node.querySelector(".moves-grid");
        movesGrid.innerHTML = "";
        for (let moveIndex = 0; moveIndex < 4; moveIndex += 1) {
            const moveNode = this.templates.move.content.firstElementChild.cloneNode(true);
            const moveInput = moveNode.querySelector(".move-pill__input");
            const moveSuggestions = moveNode.querySelector('.suggestions[data-kind="move"]');
            moveInput.value = slotData.moves?.[moveIndex] ?? "";
            new SuggestionDropdown(
                moveInput,
                moveSuggestions,
                async (query) => this.filterMoves(slotIndex, query),
                (value, label) => {
                    const team = this.getActiveTeam();
                    team.slots[slotIndex].moves[moveIndex] = label;
                    this.persist();
                }
            );
            moveInput.addEventListener("blur", () => {
                const team = this.getActiveTeam();
                team.slots[slotIndex].moves[moveIndex] = sanitizeText(moveInput.value);
                this.persist();
            });
            movesGrid.appendChild(moveNode);
        }

        const analyticsBtn = node.querySelector(".team-slot__analytics");
        analyticsBtn.addEventListener("click", () => {
            if (!this.analyticsView) {
                return;
            }
            const team = this.getActiveTeam();
            const currentSlot = team.slots[slotIndex];
            const matchup = currentSlot?.pokemonName ? this.analyzer.computeForTypes(currentSlot.types ?? []) : null;
            this.analyticsView.highlight(slotIndex, currentSlot, matchup);
        });

        const typeSummary = node.querySelector(".type-summary");
        this.renderTypeSummary(typeSummary, slotData?.types ?? []);

        if (slotData?.pokemonName) {
            await this.fillSlotDetails(slotIndex, slotData, node, { skipPersist: true });
            node.querySelector(".team-slot__pokemon").value = slotData.pokemonName;
            node.querySelector(".team-slot__item").value = slotData.item ?? "";
            node.querySelector(".team-slot__ability").value = slotData.ability ?? "";
            this.renderTypeSummary(typeSummary, slotData.types ?? []);
            this.updateBuildSummary(node, slotData);
        }

        return node;
    }

    populatePokemonSelect(select, selected) {
        select.innerHTML = "";
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Escolha";
        select.appendChild(placeholder);
        const fragment = document.createDocumentFragment();
        this.pokemonIndex.forEach((entry) => {
            const option = document.createElement("option");
            option.value = entry.name;
            option.textContent = `${entry.displayName} (#${entry.id.toString().padStart(4, "0")})`;
            if (entry.name === selected) {
                option.selected = true;
            }
            fragment.appendChild(option);
        });
        select.appendChild(fragment);
    }

    async handlePokemonSelection(slotIndex, pokemonName, node) {
        const team = this.getActiveTeam();
        if (!pokemonName) {
            team.slots[slotIndex] = this.store.createEmptySlot();
            this.persist();
            await this.renderActiveTeam();
            return;
        }
        try {
            const slot = team.slots[slotIndex] ?? this.store.createEmptySlot();
            slot.pokemonName = pokemonName;
            slot.displayName = formatName(pokemonName);
            await this.fillSlotDetails(slotIndex, slot, node);
            this.renderTypeSummary(node.querySelector(".type-summary"), slot.types ?? []);
            this.persist();
            if (this.analyticsView) {
                this.analyticsView.render(team, this.analyzer);
            }
            if (this.detailView) {
                this.detailView.renderPokemon(slot.pokemonName);
            }
        } catch (error) {
            console.error("Erro ao processar Pokémon no slot", error);
            this.banner.show("Não foi possível carregar dados do Pokémon selecionado.");
        }
    }

    async handleFormSelection(slotIndex, formName, node) {
        if (!formName) {
            return;
        }
        const team = this.getActiveTeam();
        const slot = team.slots[slotIndex];
        if (!slot) {
            return;
        }
        slot.pokemonName = formName;
        slot.displayName = formatName(formName);
        await this.fillSlotDetails(slotIndex, slot, node);
        this.renderTypeSummary(node.querySelector(".type-summary"), slot.types ?? []);
        this.persist();
        if (this.analyticsView) {
            this.analyticsView.render(team, this.analyzer);
        }
        if (this.detailView) {
            this.detailView.renderPokemon(slot.pokemonName);
        }
    }

    async fillSlotDetails(slotIndex, slot, node, options = {}) {
        const pokemon = await this.api.getPokemon(slot.pokemonName);
        slot.types = pokemon.types.map(({ type }) => type.name);
        slot.ability = slot.ability ?? (pokemon.abilities[0]?.ability.name ?? null);
        slot.moves = slot.moves ?? Array(4).fill("");
        slot.speciesName = pokemon.species.name;
        slot.formName = pokemon.forms?.[0]?.name ?? slot.pokemonName;

        await this.populateForms(node.querySelector(".team-slot__form"), slot.speciesName, slot.pokemonName);
        this.populateAbilities(node.querySelector(".team-slot__ability"), pokemon, slot.ability);
        this.renderTypeSummary(node.querySelector(".type-summary"), slot.types);

        if (!options.skipPersist) {
            const team = this.getActiveTeam();
            team.slots[slotIndex] = slot;
        }
    }

    async populateForms(select, speciesName, current) {
        select.innerHTML = "";
        const species = await this.api.getSpecies(speciesName);
        const forms = species.varieties?.map((entry) => entry.pokemon) ?? [];
        if (forms.length <= 1) {
            select.disabled = true;
            return;
        }
        const fragment = document.createDocumentFragment();
        forms.forEach((form) => {
            const option = document.createElement("option");
            option.value = form.name;
            option.textContent = formatName(form.name);
            if (form.name === current) {
                option.selected = true;
            }
            fragment.appendChild(option);
        });
        select.appendChild(fragment);
        select.disabled = false;
    }

    populateAbilities(select, pokemon, selected) {
        select.innerHTML = "";
        const fragment = document.createDocumentFragment();
        pokemon.abilities.forEach((entry) => {
            const option = document.createElement("option");
            option.value = entry.ability.name;
            option.textContent = `${formatName(entry.ability.name)}${entry.is_hidden ? " (Oculta)" : ""}`;
            if (entry.ability.name === selected) {
                option.selected = true;
            }
            fragment.appendChild(option);
        });
        select.appendChild(fragment);
        select.disabled = false;
    }

    updateBuildSummary(node, slot) {
        const build = node.querySelector(".team-slot__build");
        if (!build) {
            return;
        }
        const evsEl = build.querySelector(".team-slot__evs");
        const ivsEl = build.querySelector(".team-slot__ivs");
        const natureEl = build.querySelector(".team-slot__nature");
        const teraEl = build.querySelector(".team-slot__tera");
        const roleEl = build.querySelector(".team-slot__role");
        const notesEl = build.querySelector(".team-slot__notes");
        const metaRow = build.querySelector(".team-slot__meta");

        const evSpread = formatSpread(slot?.evs);
        const ivSpread = formatIVSpread(slot?.ivs);
        const natureLabel = slot?.nature ? formatName(slot.nature) : "";
        const teraLabel = slot?.teraType ? `Tera ${formatName(slot.teraType)}` : "";
        const rawRole = sanitizeText(slot?.role ?? "");
        const roleLabel = rawRole ? rawRole.replace(/\s+/g, " ").trim() : "";
        const notesLabel = sanitizeText(slot?.notes ?? "");

        if (evsEl) {
            evsEl.textContent = evSpread || "Padrão";
        }
        if (ivsEl) {
            ivsEl.textContent = ivSpread || "31 em todos";
        }
        if (natureEl) {
            natureEl.textContent = natureLabel || "Padrão";
        }
        if (teraEl) {
            teraEl.textContent = teraLabel;
            teraEl.hidden = !teraLabel;
        }
        if (roleEl) {
            roleEl.textContent = roleLabel ? `Função: ${roleLabel}` : "";
            roleEl.hidden = !roleLabel;
        }
        if (notesEl) {
            notesEl.textContent = notesLabel;
            notesEl.hidden = !notesLabel;
        }
        if (metaRow) {
            metaRow.hidden = !(teraLabel || roleLabel);
        }
        const hasCustomNature = Boolean(natureLabel);
        const hasCustomEvs = Boolean(evSpread);
        const hasCustomIvs = Boolean(ivSpread);
        const hasCustomMeta = Boolean(teraLabel || roleLabel || notesLabel);
        build.hidden = !(hasCustomNature || hasCustomEvs || hasCustomIvs || hasCustomMeta);
    }

    renderTypeSummary(container, types) {
        container.innerHTML = "";
        types.forEach((typeName) => {
            const badge = document.createElement("span");
            badge.className = "type-badge";
            badge.dataset.type = typeName;
            badge.textContent = formatName(typeName);
            container.appendChild(badge);
        });
    }

    async filterItems(query) {
        if (!this.itemList) {
            this.itemList = await this.api.listItems();
        }
        const normalized = query.toLowerCase();
        return this.itemList.filter((item) => item.name.includes(normalized) || item.displayName.toLowerCase().includes(normalized)).slice(0, 20);
    }

    async filterMoves(slotIndex, query) {
        const team = this.getActiveTeam();
        const slot = team.slots[slotIndex];
        if (!slot?.pokemonName) {
            return [];
        }
        const pokemon = await this.api.getPokemon(slot.pokemonName);
        const normalized = query.toLowerCase();
        const uniqueMoves = new Map();
        pokemon.moves.forEach((entry) => {
            const key = entry.move.name;
            if (!uniqueMoves.has(key)) {
                uniqueMoves.set(key, entry.move.name);
            }
        });
        return Array.from(uniqueMoves.values())
            .filter((name) => {
                const formatted = formatName(name).toLowerCase();
                return name.includes(normalized) || formatted.includes(normalized);
            })
            .slice(0, 30)
            .map((name) => ({
                value: name,
                label: formatName(name),
            }));
    }

    clearSlot(slotIndex) {
        const team = this.getActiveTeam();
        team.slots[slotIndex] = this.store.createEmptySlot();
        this.persist();
        this.renderActiveTeam();
    }

    persist() {
        this.store.save(this.teams);
    }

    async applyGeneratedTeam(generated) {
        if (!generated) {
            throw new Error("Time meta inválido.");
        }
        const team = this.getActiveTeam();
        if (!team) {
            throw new Error("Nenhum time ativo para aplicar o meta.");
        }

        const cleanText = (value) => {
            const trimmed = sanitizeText(value ?? "");
            return trimmed || null;
        };

        team.meta = {
            id: cleanText(generated.id),
            name: cleanText(generated.name),
            mode: cleanText(generated.mode),
            format: cleanText(generated.format),
            region: cleanText(generated.region),
            style: cleanText(generated.style),
            source: cleanText(generated.source),
            notes: cleanText(generated.notes),
        };

        if (team.meta.name && /^time \d+$/i.test(team.name)) {
            team.name = team.meta.name;
        }

        for (let index = 0; index < TEAM_LIMIT; index += 1) {
            const metaSlot = generated.slots?.[index];
            if (!metaSlot || !metaSlot.species) {
                team.slots[index] = this.store.createEmptySlot();
                continue;
            }

            const slug = toSlug(metaSlot.species);
            const baseSlot = this.store.createEmptySlot();
            baseSlot.pokemonName = slug;
            baseSlot.speciesName = slug;
            baseSlot.formName = slug;
            baseSlot.displayName = formatName(slug);
            baseSlot.ability = metaSlot.ability ? toSlug(metaSlot.ability) : null;
            baseSlot.item = sanitizeText(metaSlot.item ?? baseSlot.item);
            baseSlot.moves = Array.from({ length: 4 }, (_, moveIndex) => sanitizeText(metaSlot.moves?.[moveIndex] ?? ""));
            baseSlot.evs = metaSlot.evs ? { ...metaSlot.evs } : null;
            baseSlot.ivs = metaSlot.ivs ? { ...metaSlot.ivs } : null;
            baseSlot.nature = metaSlot.nature ? toSlug(metaSlot.nature) : null;
            baseSlot.teraType = metaSlot.teraType ? toSlug(metaSlot.teraType) : null;
            baseSlot.role = cleanText(metaSlot.role);
            baseSlot.notes = sanitizeText(metaSlot.notes ?? "");
            team.slots[index] = baseSlot;
        }

        this.persist();
        this.renderTabs();
        await this.renderActiveTeam();
    }

    async createTeam() {
        const team = this.createTeamSkeleton();
        this.teams.push(team);
        this.activeTeamId = team.id;
        this.persist();
        this.renderTabs();
        await this.renderActiveTeam();
    }

    async duplicateActiveTeam() {
        const team = this.getActiveTeam();
        if (!team) {
            return;
        }
        const clone = {
            id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `team-${Date.now()}`,
            name: `${team.name} (cópia)`,
            slots: team.slots.map((slot) => ({ ...slot, moves: [...(slot.moves ?? [])] })),
        };
        this.teams.push(clone);
        this.activeTeamId = clone.id;
        this.persist();
        this.renderTabs();
        await this.renderActiveTeam();
    }

    async deleteActiveTeam() {
        if (this.teams.length <= 1) {
            this.banner.show("Mantenha pelo menos um time cadastrado.");
            return;
        }
        const index = this.teams.findIndex((team) => team.id === this.activeTeamId);
        if (index === -1) {
            return;
        }
        this.teams.splice(index, 1);
        this.activeTeamId = this.teams[Math.max(0, index - 1)].id;
        this.persist();
        this.renderTabs();
        await this.renderActiveTeam();
    }

    async renameTeam(teamId, button) {
        const team = this.teams.find((entry) => entry.id === teamId);
        if (!team) {
            return;
        }
        const newName = prompt("Nome do time", team.name);
        if (!newName) {
            return;
        }
        team.name = sanitizeText(newName) || team.name;
        this.persist();
        this.renderTabs();
    }

    async clearActiveTeam() {
        const team = this.getActiveTeam();
        if (!team) {
            return;
        }
        const hasContent = team.slots.some((slot) => {
            if (!slot) {
                return false;
            }
            const hasMoves = Array.isArray(slot.moves) && slot.moves.some((move) => sanitizeText(move));
            return (
                sanitizeText(slot.pokemonName) ||
                sanitizeText(slot.item) ||
                sanitizeText(slot.ability) ||
                hasMoves ||
                slot.evs ||
                slot.ivs ||
                slot.nature ||
                slot.teraType ||
                slot.role ||
                sanitizeText(slot.notes)
            );
        });
        if (!hasContent && !team.meta) {
            this.banner?.show("O time já está vazio.");
            return;
        }
        const shouldClear = typeof window !== "undefined" && window.confirm
            ? window.confirm("Deseja realmente limpar todos os slots deste time?")
            : true;
        if (!shouldClear) {
            return;
        }
        team.slots = Array.from({ length: TEAM_LIMIT }, () => this.store.createEmptySlot());
        team.meta = null;
        this.persist();
        await this.renderActiveTeam();
        this.banner?.show("Time limpo com sucesso.");
    }

    addPokemonToActiveTeam(pokemonName) {
        const team = this.getActiveTeam();
        const emptyIndex = team.slots.findIndex((slot) => !slot.pokemonName);
        if (emptyIndex === -1) {
            this.banner.show("Todos os slots já estão preenchidos. Remova um para adicionar outro.");
            return;
        }
        const select = this.container.querySelector(`.team-slot[data-slot="${emptyIndex}"] .team-slot__pokemon`);
        if (select) {
            select.value = pokemonName;
            select.dispatchEvent(new Event("change"));
        }
    }
}

class AnalyticsView {
    constructor(container, template) {
        this.container = container;
        this.template = template;
        this.currentHighlight = null;
    }

    render(team, analyzer) {
        const filledCount = team.slots.filter((slot) => slot.pokemonName).length;
        if (!filledCount) {
            this.container.dataset.empty = "";
            this.container.innerHTML = `
                <div class="empty-state">
                    <p>Monte um time para analisar cobertura.</p>
                </div>
            `;
            return;
        }
        delete this.container.dataset.empty;
        this.container.innerHTML = "";

        const perPokemon = document.createElement("div");
        perPokemon.className = "analytics__pokemons";
        team.slots.forEach((slot, index) => {
            if (!slot?.pokemonName) {
                return;
            }
            const matchup = analyzer.computeForTypes(slot.types ?? []);
            const groups = analyzer.classifyMatchup(matchup);
            const card = this.createTypeCard({
                title: slot.displayName ?? formatName(slot.pokemonName),
                types: slot.types,
                groups,
                slotIndex: index,
            });
            perPokemon.appendChild(card);
        });

        const summary = this.createTeamSummary(team, analyzer);
        this.container.append(perPokemon, summary);
    }

    createTypeCard({ title, types, groups, slotIndex }) {
        const node = this.template.content.firstElementChild.cloneNode(true);
        node.dataset.slotIndex = slotIndex;
        node.querySelector(".type-card__title").textContent = title;
        const typesEl = node.querySelector(".type-card__types");
        types.forEach((type) => {
            const badge = document.createElement("span");
            badge.className = "type-badge";
            badge.dataset.type = type;
            badge.textContent = formatName(type);
            typesEl.appendChild(badge);
        });
        const grid = node.querySelector(".type-card__grid");
        const addRow = (label, items) => {
            const dt = document.createElement("dt");
            dt.textContent = label;
            const dd = document.createElement("dd");
            if (!items.length) {
                dd.textContent = "Nenhum";
            } else {
                items.forEach((item) => {
                    const tag = document.createElement("span");
                    tag.className = "type-tag";
                    tag.dataset.type = typeof item === "string" ? item : item.type;
                    tag.textContent = formatName(typeof item === "string" ? item : item.type ?? item);
                    dd.appendChild(tag);
                });
            }
            grid.append(dt, dd);
        };
        addRow("Imunidades", groups.immunities);
        addRow("Fraqueza x4", groups.quadrupleWeak);
        addRow("Fraqueza x2", groups.doubleWeak);
        addRow("Resistência x0.5", groups.resist);
        addRow("Resistência x0.25", groups.doubleResist);
        return node;
    }

    createTeamSummary(team, analyzer) {
        const wrapper = document.createElement("section");
        wrapper.className = "analytics__summary";
        const heading = document.createElement("h3");
        heading.textContent = "Cobertura geral";
        wrapper.appendChild(heading);
        const aggregate = analyzer.summarizeTeam(team.slots);
        const table = document.createElement("table");
        table.className = "analytics__table";
        const thead = document.createElement("thead");
        thead.innerHTML = "<tr><th>Tipo</th><th>Fracos</th><th>Resistentes</th><th>Imunes</th></tr>";
        table.appendChild(thead);
        const tbody = document.createElement("tbody");
        aggregate.forEach((data, type) => {
            const row = document.createElement("tr");
            const typeCell = document.createElement("td");
            const badge = document.createElement("span");
            badge.className = "type-badge";
            badge.dataset.type = type;
            badge.textContent = formatName(type);
            typeCell.appendChild(badge);
            const weakCell = document.createElement("td");
            weakCell.textContent = data.weak.length ? data.weak.length : "-";
            const resistCell = document.createElement("td");
            resistCell.textContent = data.resist.length ? data.resist.length : "-";
            const immuneCell = document.createElement("td");
            immuneCell.textContent = data.immune.length ? data.immune.length : "-";
            row.append(typeCell, weakCell, resistCell, immuneCell);
            tbody.appendChild(row);
        });
        table.appendChild(tbody);
        wrapper.appendChild(table);
        return wrapper;
    }

    highlight(slotIndex, slot, matchup) {
        if (!slot?.pokemonName || !matchup) {
            return;
        }
        this.container.scrollIntoView({ behavior: "smooth" });
        this.container.querySelectorAll(".type-card").forEach((card) => card.classList.remove("is-highlighted"));
        const card = this.container.querySelector(`.type-card[data-slot-index="${slotIndex}"]`);
        if (card) {
            card.classList.add("is-highlighted");
        }
    }
}

class MatchmakerController {
    constructor({
        modal,
        trigger,
        form,
        countSelect,
        namesContainer,
        resultsSection,
        listElement,
        reshuffleButton,
    }, banner) {
        this.modal = modal;
        this.trigger = trigger;
        this.form = form;
        this.countSelect = countSelect;
        this.namesContainer = namesContainer;
        this.resultsSection = resultsSection;
        this.listElement = listElement;
        this.reshuffleButton = reshuffleButton;
        this.banner = banner;
        this.currentNames = [];
        this.handleKeydown = (event) => {
            if (event.key === "Escape" && this.modal && !this.modal.hidden) {
                this.close();
            }
        };
        this.attachEvents();
        this.syncNameInputs();
    }

    attachEvents() {
        if (this.trigger) {
            this.trigger.addEventListener("click", () => this.open());
        }
        if (this.modal) {
            this.modal.addEventListener("click", (event) => {
                const target = event.target;
                if (target.dataset.matchmakerClose !== undefined) {
                    this.close();
                }
            });
        }
        if (this.countSelect) {
            this.countSelect.addEventListener("change", () => {
                this.syncNameInputs();
                this.resetResults();
            });
        }
        if (this.form) {
            this.form.addEventListener("submit", (event) => this.handleSubmit(event));
        }
        if (this.reshuffleButton) {
            this.reshuffleButton.addEventListener("click", () => this.reshuffle());
        }
        document.addEventListener("keydown", this.handleKeydown);
    }

    resetResults() {
        if (this.listElement) {
            this.listElement.innerHTML = "";
        }
        if (this.resultsSection) {
            this.resultsSection.hidden = true;
        }
    }

    open() {
        if (!this.modal) {
            return;
        }
        this.modal.hidden = false;
        document.body.style.overflow = "hidden";
        const firstInput = this.namesContainer?.querySelector("input");
        if (firstInput) {
            firstInput.focus();
        }
    }

    close() {
        if (!this.modal) {
            return;
        }
        this.modal.hidden = true;
        document.body.style.overflow = "";
    }

    syncNameInputs() {
        if (!this.namesContainer || !this.countSelect) {
            return;
        }
        const existingInputs = this.namesContainer.querySelectorAll("input");
        if (existingInputs.length) {
            this.currentNames = Array.from(existingInputs).map((input, index) => {
                const value = sanitizeText(input.value);
                return value || `Jogador ${index + 1}`;
            });
        }
        const count = Number(this.countSelect.value) || 2;
        this.namesContainer.innerHTML = "";
        const fragment = document.createDocumentFragment();
        for (let index = 0; index < count; index += 1) {
            const wrapper = document.createElement("div");
            wrapper.className = "matchmaker__name-input";
            const label = document.createElement("label");
            label.textContent = `Jogador ${index + 1}`;
            const input = document.createElement("input");
            input.type = "text";
            input.name = `player-${index}`;
            input.placeholder = `Jogador ${index + 1}`;
            input.value = this.currentNames[index] ?? "";
            label.appendChild(input);
            wrapper.appendChild(label);
            fragment.appendChild(wrapper);
        }
        this.namesContainer.appendChild(fragment);
    }

    handleSubmit(event) {
        event.preventDefault();
        const inputs = this.namesContainer?.querySelectorAll("input") ?? [];
        if (!inputs.length) {
            return;
        }
        const names = Array.from(inputs).map((input, index) => {
            const value = sanitizeText(input.value);
            return value || `Jogador ${index + 1}`;
        });
        const uniqueNames = this.ensureUniqueNames(names);
        this.currentNames = uniqueNames;
        this.renderMatches(uniqueNames);
    }

    ensureUniqueNames(names) {
        const seen = new Map();
        return names.map((name) => {
            const count = seen.get(name) ?? 0;
            seen.set(name, count + 1);
            if (count === 0) {
                return name;
            }
            return `${name} (${count + 1})`;
        });
    }

    reshuffle() {
        if (!this.currentNames.length) {
            this.banner?.show("Cadastre os jogadores antes de embaralhar novamente.");
            return;
        }
        this.renderMatches(this.currentNames);
    }

    renderMatches(names) {
        if (!this.listElement || !this.resultsSection) {
            return;
        }
        const matches = this.generateMatches(names);
        this.listElement.innerHTML = "";
        const fragment = document.createDocumentFragment();
        matches.forEach(({ home, away }) => {
            const item = document.createElement("li");
            item.textContent = `${home} vs ${away}`;
            fragment.appendChild(item);
        });
        this.listElement.appendChild(fragment);
        this.resultsSection.hidden = matches.length === 0;
        if (!matches.length) {
            this.banner?.show("É necessário pelo menos dois jogadores para gerar confrontos.");
        }
    }

    generateMatches(names) {
        const matches = [];
        for (let i = 0; i < names.length; i += 1) {
            for (let j = i + 1; j < names.length; j += 1) {
                matches.push({ home: names[i], away: names[j] });
            }
        }
        return this.shuffle(matches);
    }

    shuffle(items) {
        const array = [...items];
        for (let index = array.length - 1; index > 0; index -= 1) {
            const randomIndex = Math.floor(Math.random() * (index + 1));
            [array[index], array[randomIndex]] = [array[randomIndex], array[index]];
        }
        return array;
    }
}

class App {
    constructor() {
        this.api = new PokeApiClient();
        this.banner = new StatusBanner(document.getElementById("status-banner"));
        this.analyzer = new TypeAnalyzer(this.api);
        this.store = new TeamStore();
    }

    async init() {
        try {
            const detailViewElement = document.getElementById("detail-view");
            const teamEditor = document.getElementById("team-editor");
            const slotTemplate = document.getElementById("team-slot-template");
            const moveTemplate = document.getElementById("move-pill-template");
            const analyticsContainer = document.getElementById("analytics-view");
            const typeCardTemplate = document.getElementById("type-breakdown-template");
            const catalogElements = {
                listElement: document.getElementById("catalog-list"),
                template: document.getElementById("catalog-card-template"),
                loadMoreButton: document.getElementById("catalog-more"),
                typeFilter: document.getElementById("type-filter"),
                clearButton: document.getElementById("clear-catalog"),
                searchInput: document.getElementById("catalog-search-input"),
            };

            const needsTeamBuilder = Boolean(teamEditor && slotTemplate && moveTemplate);
            const needsCatalog = Boolean(catalogElements.listElement && catalogElements.template);
            const needsDetail = Boolean(detailViewElement);
            const needsAnalytics = Boolean(analyticsContainer && typeCardTemplate);

            if (!needsTeamBuilder && !needsCatalog && !needsDetail) {
                this.banner.hide();
                return;
            }

            this.banner.show("Carregando dados iniciais...");
            const [index, types] = await Promise.all([
                needsTeamBuilder || needsCatalog ? this.api.listAllPokemon() : Promise.resolve([]),
                needsTeamBuilder || needsCatalog || needsAnalytics
                    ? (async () => {
                          await this.analyzer.init();
                          return this.analyzer.typeNames;
                      })()
                    : Promise.resolve([]),
            ]);

            const detailView = detailViewElement ? new DetailView(detailViewElement, this.api, this.analyzer, this.banner) : null;
            const analyticsView = needsAnalytics ? new AnalyticsView(analyticsContainer, typeCardTemplate) : null;
            let teamManager = null;
            if (needsTeamBuilder) {
                teamManager = new TeamManager(
                    teamEditor,
                    {
                        slot: slotTemplate,
                        move: moveTemplate,
                    },
                    this.api,
                    this.analyzer,
                    this.store,
                    analyticsView,
                    this.banner,
                    index,
                    detailView
                );
                await teamManager.init();
                try {
                    const pending = sessionStorage.getItem(PENDING_TEAM_MEMBER_KEY);
                    if (pending) {
                        sessionStorage.removeItem(PENDING_TEAM_MEMBER_KEY);
                        teamManager.addPokemonToActiveTeam(pending);
                        this.banner.show(`${formatName(pending)} foi enviado do Pokédex.`, 3500);
                    }
                } catch (storageError) {
                    console.warn("Não foi possível recuperar o envio do Pokédex", storageError);
                }
            }

            const generatorForm = document.getElementById("team-generator-form");
            if (teamManager && generatorForm) {
                const metaService = new MetaTeamService({
                    registryUrl: META_TEAM_REGISTRY_URL,
                    fallbackPath: META_TEAM_FALLBACK_PATH,
                });
                new TeamGeneratorController(generatorForm, teamManager, metaService, this.banner);
            }

            const showdownForm = document.getElementById("showdown-import-form");
            const showdownTextarea = document.getElementById("showdown-import-text");
            const showdownClear = document.getElementById("showdown-import-clear");
            const showdownModal = document.getElementById("showdown-modal");
            const showdownTrigger = document.getElementById("showdown-open");
            const closeShowdownModal = () => {
                if (!showdownModal) {
                    return;
                }
                showdownModal.hidden = true;
                document.body.style.overflow = "";
            };
            const openShowdownModal = () => {
                if (!showdownModal) {
                    return;
                }
                showdownModal.hidden = false;
                document.body.style.overflow = "hidden";
                showdownTextarea?.focus();
            };
            if (showdownModal) {
                showdownModal.addEventListener("click", (event) => {
                    const target = event.target;
                    if (target?.dataset?.showdownClose !== undefined) {
                        closeShowdownModal();
                    }
                });
            }
            if (showdownTrigger) {
                showdownTrigger.addEventListener("click", () => openShowdownModal());
            }
            document.addEventListener("keydown", (event) => {
                if (event.key === "Escape" && showdownModal && !showdownModal.hidden) {
                    closeShowdownModal();
                }
            });
            if (teamManager && showdownForm && showdownTextarea) {
                showdownForm.addEventListener("submit", async (event) => {
                    event.preventDefault();
                    const raw = showdownTextarea.value;
                    const parsed = ShowdownImporter.parseTeam(raw);
                    if (!parsed.slots.length) {
                        this.banner.show("Cole um time válido exportado do Showdown para importar.");
                        return;
                    }
                    const formatHint = sanitizeText(parsed.format ?? "");
                    const normalizedFormat = formatHint ? toSlug(formatHint) : "";
                    const detectedFormat = normalizedFormat.includes("double") || normalizedFormat.includes("vgc") ? "doubles" : "singles";
                    const slots = Array.from({ length: TEAM_LIMIT }, (_, index) => parsed.slots[index] ?? null);
                    const generated = {
                        id: null,
                        name: sanitizeText(parsed.name ?? "") || "Time importado Showdown",
                        mode: "custom",
                        format: detectedFormat,
                        region: null,
                        style: null,
                        source: "Pokémon Showdown",
                        notes: formatHint || null,
                        slots,
                    };
                    try {
                        await teamManager.applyGeneratedTeam(generated);
                        this.banner.show("Time importado do Showdown com sucesso.", 4500);
                        showdownTextarea.value = "";
                        closeShowdownModal();
                        teamEditor?.scrollIntoView({ behavior: "smooth" });
                    } catch (error) {
                        console.error("Falha ao importar time do Showdown", error);
                        this.banner.show("Não foi possível importar este texto do Showdown.", 5000);
                    }
                });
                if (showdownClear) {
                    showdownClear.addEventListener("click", () => {
                        showdownTextarea.value = "";
                        showdownTextarea.focus();
                    });
                }
            }

            const matchmakerModal = document.getElementById("matchmaker");
            const matchmakerForm = document.getElementById("matchmaker-form");
            const matchmakerNames = document.getElementById("matchmaker-names");
            const matchmakerCount = document.getElementById("matchmaker-count");
            const matchmakerResults = document.getElementById("matchmaker-results");
            const matchmakerList = document.getElementById("matchmaker-list");
            const matchmakerTrigger = document.getElementById("matchmaker-open");
            const matchmakerReshuffle = document.getElementById("matchmaker-reshuffle");
            if (matchmakerModal && matchmakerForm && matchmakerNames && matchmakerCount && matchmakerList && matchmakerTrigger && matchmakerResults && matchmakerReshuffle) {
                new MatchmakerController(
                    {
                        modal: matchmakerModal,
                        trigger: matchmakerTrigger,
                        form: matchmakerForm,
                        countSelect: matchmakerCount,
                        namesContainer: matchmakerNames,
                        resultsSection: matchmakerResults,
                        listElement: matchmakerList,
                        reshuffleButton: matchmakerReshuffle,
                    },
                    this.banner
                );
            }

            const detailSearch = document.getElementById("detail-search");
            const detailInput = document.getElementById("detail-search-input");
            if (detailSearch && detailInput && detailView) {
                detailSearch.addEventListener("submit", async (event) => {
                    event.preventDefault();
                    const query = sanitizeText(detailInput.value).toLowerCase();
                    if (!query) {
                        this.banner.show("Informe um nome ou número para pesquisar.");
                        return;
                    }
                    await detailView.renderPokemon(query);
                });

                const params = new URLSearchParams(window.location.search);
                const fromQuery = sanitizeText(params.get("pokemon"));
                if (fromQuery) {
                    detailInput.value = fromQuery;
                    await detailView.renderPokemon(fromQuery.toLowerCase());
                }
            }

            let catalog = null;
            if (needsCatalog) {
                catalog = new CatalogController(
                    catalogElements,
                    this.api,
                    detailView,
                    teamManager,
                    this.analyzer,
                    this.banner
                );
                await catalog.init(index, types);
            }

            const searchForm = document.getElementById("catalog-search");
            if (needsCatalog && catalog && searchForm) {
                searchForm.addEventListener("submit", async (event) => {
                    event.preventDefault();
                    await catalog.applyFilters();
                });
                const input = document.getElementById("catalog-search-input");
                if (input) {
                    let debounce = null;
                    input.addEventListener("input", () => {
                        clearTimeout(debounce);
                        debounce = setTimeout(async () => {
                            await catalog.applyFilters();
                        }, 250);
                    });
                }
            }

            const refreshAnalytics = document.getElementById("refresh-analytics");
            if (refreshAnalytics && analyticsView && teamManager) {
                refreshAnalytics.addEventListener("click", () => {
                    analyticsView.render(teamManager.getActiveTeam(), this.analyzer);
                    this.banner.show("Coberturas recalculadas.");
                });
            }
        } catch (error) {
            console.error("Falha na inicialização", error);
            this.banner.show("Não foi possível carregar todos os dados. Verifique sua conexão.", 5000);
        } finally {
            this.banner.hide();
        }
    }
}

window.addEventListener("DOMContentLoaded", () => {
    const app = new App();
    app.init();
});
