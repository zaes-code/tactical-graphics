import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
    Badge,
    Box,
    Button,
    Checkbox,
    Chip,
    Dialog,
    DialogContent,
    DialogTitle,
    Divider,
    FormControlLabel,
    Menu,
    FormGroup,
    IconButton,
    InputAdornment,
    MenuItem,
    Paper,
    Select,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Tooltip,
    Typography,
} from '@mui/material';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import FilterAltIcon from '@mui/icons-material/FilterAlt';
import GridViewIcon from '@mui/icons-material/GridView';
import CloseIcon from '@mui/icons-material/Close';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import FileUploadIcon from '@mui/icons-material/FileUpload';

import type {EditMode} from '@zaes/tactical-graphics';
import type {MapEngineCapabilities} from './mapEngine';
import {getDisplayName, isFieldOfFire, isRectangular, TacticalGraphicHostility, TacticalGraphicName} from '@zaes/tactical-graphics';
import {GRAPHIC_CATEGORIES, TacticalGraphicCategory} from '@zaes/tactical-graphics';
import {DEFAULT_STANDARDS, GRAPHIC_ENTITY_CODES, getSpecifications, resolveStandard, TacticalGraphicSpecification} from '@zaes/tactical-graphics';
import type {SymbologyStandard} from '@zaes/tactical-graphics';
import {DEFAULT_PALETTE} from '@zaes/tactical-graphics';
import type {TacticalGraphicsConfigOptions} from '@zaes/tactical-graphics';
import {getGraphicThumbnailSvg, getGraphicThumbnailUrl} from '@zaes/tactical-graphics/thumbnails';

interface Props {
    /**
     * The standards order from the settings: which standard's version each graphic is drawn as.
     * The list tags every graphic with it, and the search matches it. Unset is the default order.
     */
    standards?: readonly SymbologyStandard[];
    /** Arms the draw tool for `name`. The panel calls it when a graphic in the list is clicked. */
    onDrawTacticalGraphics(name: TacticalGraphicName): void;
    /** Abandons the draw in progress. */
    onCancelDrawing(): void;
    onShapeChange(name: TacticalGraphicName): void;
    onReset(): void;
    /** Hostility applied to every sample that accepts one; undefined = leave default. */
    /**
     * Draws a sample of each graphic currently listed.
     *
     * `names` is what the panel is showing — the specification filter and the category
     * checkboxes, narrowed by the search box. The sweep is a way of *looking* at the
     * library, so it should show what the operator has asked to look at; drawing all 273
     * every time made it useless for checking one category.
     */
    onDrawSamples(hostility: TacticalGraphicHostility | undefined, names: TacticalGraphicName[]): void;
    onClearAll(): void;
    /** Downloads every graphic on the map as a .geojson file. */
    onExportGeoJson(): void;
    /** Formats beyond GeoJSON the engine can write; the Export button becomes a menu. */
    exportFormats?: Array<{label: string; run(): void}>;
    /** Replaces everything on the map with the graphics in `file`. */
    onImportGeoJson(file: File): void;
    interactionMode: EditMode;
    defaultShape: TacticalGraphicName;
    /** The colors the thumbnails are recolored to. @see thumbnailInkFor */
    thumbnailInk: ThumbnailInk;
    /**
     * What the live engine can actually do.
     *
     * The panel **grays** what an engine does not support and puts the reason on the
     * tooltip, rather than hiding it. A missing control reads as a different app; a
     * live control that silently does nothing is worse still. A disabled one with
     * "MapLibre has no draw interaction yet" is the honest version, and it makes the
     * state of the port visible from the UI. @see mapEngine.ts
     */
    capabilities: MapEngineCapabilities;
}

interface GraphicOption {
    label: string;
    value: TacticalGraphicName;
    category: string;
    /** The specifications that define this graphic — FM 1-02.2, APP-06, or both. */
    specifications: readonly TacticalGraphicSpecification[];
    isNew?: boolean;
}

// Graphics added in the latest batch — highlighted yellow for easy testing
const NEW_GRAPHICS = new Set<TacticalGraphicName>([
    /*TacticalGraphicName.Infiltration,
    TacticalGraphicName.MovementToContact,
    TacticalGraphicName.FrontalAttack,
    // TacticalGraphicName.FlankAttack,
    TacticalGraphicName.TurningMovement,
    TacticalGraphicName.Pursuit,
    TacticalGraphicName.Envelopment,
    // TacticalGraphicName.DoubleEnvelopment,
    TacticalGraphicName.MobileDefense,
    TacticalGraphicName.Ambush,
    TacticalGraphicName.ReliefInPlace,
    TacticalGraphicName.LimitedAccessArea,
    TacticalGraphicName.MovingConvoy,
    TacticalGraphicName.HaltedConvoy,
    // TacticalGraphicName.TargetReferencePoint,
    // TacticalGraphicName.PointTarget,
    TacticalGraphicName.LinearTarget,
    TacticalGraphicName.FinalProtectiveFire,
    TacticalGraphicName.LinearSmokeTarget,
    TacticalGraphicName.SmokeObscurantPresent,
    TacticalGraphicName.SmokeObscurantPlanned,
    TacticalGraphicName.GroupOrSeriesOfTargets,
    // TacticalGraphicName.SeriesOfTargets,
    // TacticalGraphicName.FireSupportStation,
    TacticalGraphicName.WeaponSensorRangeFanCircular,
    TacticalGraphicName.WeaponSensorRangeFanSector,
    TacticalGraphicName.AttackByFire,
    TacticalGraphicName.Destroy,
    TacticalGraphicName.Exfiltrate,
    TacticalGraphicName.FollowAndAssume,
    TacticalGraphicName.FollowAndSupport,
    TacticalGraphicName.Interdict,
    TacticalGraphicName.Neutralize,
    TacticalGraphicName.SupportByFire,
    TacticalGraphicName.Suppress,*/
]);

const CATEGORY_ORDER: string[] = Object.values(TacticalGraphicCategory);
const ALL_CATEGORIES: TacticalGraphicCategory[] = Object.values(TacticalGraphicCategory);

const ALL_SPECIFICATIONS: TacticalGraphicSpecification[] = Object.values(TacticalGraphicSpecification);

/** How each standard is named on screen. The tag says MIL-STD-2525; the edition the tag was read from is E. */
const SPECIFICATION_LABEL: Record<TacticalGraphicSpecification, string> = {
    [TacticalGraphicSpecification.MIL_STD_2525]: 'MIL-STD-2525E',
    [TacticalGraphicSpecification.FM1_02_2]: 'FM 1-02.2',
    [TacticalGraphicSpecification.APP6]: 'APP-06',
};

/** How a resolved standard is tagged on a list row: short, since it sits beside the name. */
const STANDARD_TAG: Record<SymbologyStandard, string> = {'MIL-STD-2525E': '2525E', 'FM 1-02.2': 'FM', 'APP-6(E)': 'APP-6'};

/**
 * The standard a list row is drawn as. Dimmed for a graphic only that standard defines, where the
 * order changes nothing; plain where the order chose it from several.
 */
function StandardTag({standard, specifications}: {standard: SymbologyStandard; specifications: readonly TacticalGraphicSpecification[]}) {
    const chosen = specifications.length > 1;
    return (
        <Typography
            data-testid="standard-tag"
            title={chosen ? `Drawn as ${standard}'s version (also in ${specifications.map(sp => SPECIFICATION_LABEL[sp]).join(', ')})` : `Only ${standard} defines this graphic`}
            sx={{fontSize: '0.55rem', fontWeight: 600, letterSpacing: '0.04em', flex: 'none', color: chosen ? 'text.secondary' : 'text.disabled'}}
        >
            {STANDARD_TAG[standard]}
        </Typography>
    );
}

/** Case and punctuation folded away, so "app6", "APP-6(E)" and "app-06" all find APP-6. */
const searchKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * How the panel filters by standard: everything, one standard's graphics, or the ones all three share.
 *
 * One option per standard rather than "both" and "only" options, which stopped meaning anything
 * once there were three standards. A graphic is in as many standards as define it, so the three
 * single-standard counts overlap and add up to more than the registry.
 */
type SpecificationFilter = 'all' | TacticalGraphicSpecification | 'allThree';

const SPECIFICATION_FILTERS: {value: SpecificationFilter; label: string; help: string}[] = [
    {value: 'all', label: 'All', help: 'Every graphic in the registry'},
    {value: TacticalGraphicSpecification.MIL_STD_2525, label: '2525E', help: 'Graphics in MIL-STD-2525E Change 1'},
    {value: TacticalGraphicSpecification.FM1_02_2, label: 'FM 1-02.2', help: 'Graphics in US Army FM 1-02.2'},
    {value: TacticalGraphicSpecification.APP6, label: 'APP-06', help: 'Graphics in NATO APP-06'},
    {value: 'allThree', label: 'All three', help: 'Graphics in all three standards'},
];

function matchesSpecificationFilter(option: GraphicOption, filter: SpecificationFilter): boolean {
    if (filter === 'all') return true;
    if (filter === 'allThree') return ALL_SPECIFICATIONS.every(s => option.specifications.includes(s));
    return option.specifications.includes(filter);
}

const LS_CATEGORIES = 'tg_enabledCategories';
const LS_SPECIFICATION_FILTER = 'tg_specificationFilter';

function loadEnabledCategories(): Set<TacticalGraphicCategory> {
    try {
        const raw = localStorage.getItem(LS_CATEGORIES);
        if (raw) {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                const valid = (parsed as string[]).filter(c =>
                    ALL_CATEGORIES.includes(c as TacticalGraphicCategory)
                ) as TacticalGraphicCategory[];
                if (valid.length > 0) return new Set(valid);
            }
        }
    } catch {}
    return new Set(ALL_CATEGORIES);
}

function loadSpecificationFilter(): SpecificationFilter {
    try {
        const raw = localStorage.getItem(LS_SPECIFICATION_FILTER);
        if (raw && SPECIFICATION_FILTERS.some(f => f.value === raw)) return raw as SpecificationFilter;
    } catch {}
    return 'all';
}

const ALL_OPTIONS: GraphicOption[] = Object.values(TacticalGraphicName)
    .map(val => ({
        label: getDisplayName(val),
        value: val,
        category: GRAPHIC_CATEGORIES[val] ?? 'Other',
        specifications: getSpecifications(val),
        isNew: NEW_GRAPHICS.has(val),
    }))
    .sort((a, b) => {
        const ai = CATEGORY_ORDER.indexOf(a.category as TacticalGraphicCategory);
        const bi = CATEGORY_ORDER.indexOf(b.category as TacticalGraphicCategory);
        const order = (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
        return order !== 0 ? order : a.label.localeCompare(b.label);
    });

/**
 * The picture beside each option, at the thumbnail's own 260x170 aspect. Spearhead UI's
 * picker does the same.
 */
const THUMBNAIL_WIDTH_PX = 52;
const THUMBNAIL_HEIGHT_PX = 34;

/** The colors the thumbnails are baked in: the generator paints with the default palette. */
const BAKED = {
    line: DEFAULT_PALETTE.defaultLineColor,
    label: DEFAULT_PALETTE.labelFillColor,
    halo: DEFAULT_PALETTE.labelHaloColor,
    obstacle: DEFAULT_PALETTE.obstacleColor,
};

/** What the thumbnails are redrawn in, and the plate behind them. */
export interface ThumbnailInk {
    line: string;
    label: string;
    halo: string;
    obstacle: string;
}

/**
 * The thumbnails' colors, from the same merge the host applies to the library.
 *
 * Thumbnails are baked at build time in the default palette, so they cannot follow the
 * dark palette or the settings panel on their own; this is what they are recolored to.
 * The plate behind each one is the **halo** color: white under black ink by default, and
 * near-black under light ink in dark mode, so a thumbnail reads like a label on the map.
 * Obstacles turned off draw black, the fallback APP-06 8.1.4.3 names, or the line color
 * where black would vanish into a dark plate.
 */
export function thumbnailInkFor(config: TacticalGraphicsConfigOptions): ThumbnailInk {
    const line = config.defaultLineColor ?? BAKED.line;
    return {
        line,
        label: config.labelFillColor ?? BAKED.label,
        halo: config.labelHaloColor ?? BAKED.halo,
        obstacle: config.obstacleColors === false ? line : config.obstacleColor ?? BAKED.obstacle,
    };
}

const attr = (name: string, value: string) => `${name}="${value}"`;

/**
 * Swaps the baked colors for `ink`. Text is its own case: a `<text>` carries the label
 * fill and the halo, and every other black in the file is line work.
 */
function recolorThumbnail(svg: string, ink: ThumbnailInk): string {
    const swap = (tag: string, from: string, to: string) => tag.split(from).join(to);
    return svg
        .replace(/<text[^>]*>/g, tag => swap(swap(tag, attr('fill', BAKED.line), attr('fill', ink.label)), attr('stroke', BAKED.halo), attr('stroke', ink.halo)))
        .replace(/<(?!text)[a-z]+[^>]*>/g, tag => {
            let out = swap(tag, attr('stroke', BAKED.line), attr('stroke', ink.line));
            out = swap(out, attr('fill', BAKED.line), attr('fill', ink.line));
            // White fills are knockouts against the plate, so they follow it.
            out = swap(out, attr('fill', BAKED.halo), attr('fill', ink.halo));
            out = swap(out, attr('stroke', BAKED.obstacle), attr('stroke', ink.obstacle));
            return swap(out, attr('fill', BAKED.obstacle), attr('fill', ink.obstacle));
        });
}

const isBaked = (ink: ThumbnailInk) =>
    ink.line === BAKED.line && ink.label === BAKED.label && ink.halo === BAKED.halo && ink.obstacle === BAKED.obstacle;

// Keyed by name and ink: the library's own cache keys on name alone.
const recoloredThumbnails = new Map<string, string>();

/**
 * The picture beside one option, as the standard it is drawn as: the version the map will draw
 * under the settings' order, not the default order's.
 */
function graphicThumbnailUrl(name: TacticalGraphicName, standard: SymbologyStandard, ink: ThumbnailInk): string | undefined {
    if (isBaked(ink)) return getGraphicThumbnailUrl(name, standard);
    const key = `${name}|${standard}|${ink.line}|${ink.label}|${ink.halo}|${ink.obstacle}`;
    const cached = recoloredThumbnails.get(key);
    if (cached) return cached;
    const svg = getGraphicThumbnailSvg(name, standard);
    if (!svg) return undefined;
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(recolorThumbnail(svg, ink));
    recoloredThumbnails.set(key, url);
    return url;
}

const MapControls: React.FC<Props> = ({
    standards,
    capabilities,
    onDrawTacticalGraphics,
    onCancelDrawing,
    onShapeChange,
    onReset,
    onDrawSamples,
    onClearAll,
    onExportGeoJson,
    exportFormats,
    onImportGeoJson,
    interactionMode,
    defaultShape,
    thumbnailInk,
}) => {
    // Hostility applied to the sample sweep. '' = leave every sample at its
    // default, which is the normal gallery view.
    const [sampleHostility, setSampleHostility] = useState<TacticalGraphicHostility | ''>('');

    const [selected, setSelected] = useState<GraphicOption | null>(
        ALL_OPTIONS.find(o => o.value === defaultShape) ?? null
    );
    const [search, setSearch] = useState('');
    const [exportMenu, setExportMenu] = useState<HTMLElement | null>(null);
    const [filterOpen, setFilterOpen] = useState(false);
    const [enabledCategories, setEnabledCategories] = useState<Set<TacticalGraphicCategory>>(loadEnabledCategories);
    const [specificationFilter, setSpecificationFilter] = useState<SpecificationFilter>(loadSpecificationFilter);
    const listRef = useRef<HTMLDivElement>(null);
    /** The hidden file input the Import button clicks on the user's behalf. */
    const importInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        localStorage.setItem(LS_CATEGORIES, JSON.stringify(Array.from(enabledCategories)));
    }, [enabledCategories]);

    useEffect(() => {
        localStorage.setItem(LS_SPECIFICATION_FILTER, specificationFilter);
    }, [specificationFilter]);

    const visibleOptions = useMemo(
        () => ALL_OPTIONS.filter(o =>
            enabledCategories.has(o.category as TacticalGraphicCategory) &&
            matchesSpecificationFilter(o, specificationFilter)
        ),
        [enabledCategories, specificationFilter]
    );

    /**
     * The standard each graphic is drawn as under the settings' order. Recomputed when the order
     * changes, so the tags and the search follow the settings panel.
     */
    const drawnAs = useMemo(() => {
        const order = standards ?? DEFAULT_STANDARDS;
        return new Map(ALL_OPTIONS.map(o => [o.value, resolveStandard(o.value, order)] as const));
    }, [standards]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return visibleOptions;
        // A name, a category, an entity code, or the standard a graphic is drawn as: typing
        // "APP-6" lists what the current order draws from APP-6(E), so a change of order in the
        // settings shows here.
        const key = searchKey(q);
        return visibleOptions.filter(o => {
            const standard = drawnAs.get(o.value)!;
            return (
                o.label.toLowerCase().includes(q) ||
                o.category.toLowerCase().includes(q) ||
                (key.length > 0 && (GRAPHIC_ENTITY_CODES[o.value] ?? '').includes(key)) ||
                (key.length > 1 && (searchKey(standard).includes(key) || searchKey(STANDARD_TAG[standard]).includes(key)))
            );
        });
    }, [search, visibleOptions, drawnAs]);

    /** Graphics the two filters are hiding between them — what the badge counts. */
    const hiddenGraphicCount = ALL_OPTIONS.length - visibleOptions.length;

    // Group filtered options by category, preserving CATEGORY_ORDER
    const groups = useMemo(() => {
        const map = new Map<string, GraphicOption[]>();
        for (const opt of filtered) {
            if (!map.has(opt.category)) map.set(opt.category, []);
            map.get(opt.category)!.push(opt);
        }
        return Array.from(map.entries());
    }, [filtered]);

    const isDrawing = interactionMode === 'drawing';

    /**
     * **Clicking a graphic in the list draws it.** There is no Add Graphic button and no Edit
     * button: picking the graphic is the whole request, and the map rests in edit mode, so a
     * click on a graphic already drawn selects it and its box offers the gestures and the
     * properties.
     *
     * **One click always draws.** A second click on the graphic being drawn used to cancel the
     * draw, so a pick that seemed not to take (nothing on the map changes until the first point)
     * was undone by the click meant to retry it, and the next pick worked: every graphic seemed
     * to need two clicks. Clicking it again now starts the draw afresh; Esc and the Cancel button
     * still cancel. @see EditAffordances
     */
    const handleSelect = (opt: GraphicOption) => {
        setSelected(opt);
        onShapeChange(opt.value);
        if (capabilities.draw) onDrawTacticalGraphics(opt.value);
    };

    // Esc cancels a draw on every engine, including those that do not listen for it themselves.
    useEffect(() => {
        if (!isDrawing) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onCancelDrawing();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isDrawing, onCancelDrawing]);

    const pointHint = selected ? getPointHint(selected.value) : null;

    return (
        <>
        <Paper
            elevation={0}
            sx={{
                position: 'absolute',
                top: 12,
                left: 12,
                zIndex: 1000,
                width: 300,
                maxHeight: 'calc(100vh - 80px)',
                display: 'flex',
                flexDirection: 'column',
                backgroundColor: 'background.paper',
                borderRadius: 1.5,
                overflow: 'hidden',
            }}
        >
            {/* Header */}
            <Box sx={{
                px: 1.5, py: 1,
                borderBottom: 1,
                borderColor: 'divider',
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                flexShrink: 0,
            }}>
                <Box sx={{flexGrow: 1, minWidth: 0}}>
                    <Typography sx={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        letterSpacing: '0.1em',
                        textTransform: 'uppercase',
                        color: 'primary.main',
                    }}>
                        Tactical Graphics
                    </Typography>
                    {/*
                     * The standards this library implements. Worth stating in the
                     * header rather than burying in the filter: which catalogue a symbol
                     * comes from is the first thing a NATO user asks, and until now the
                     * app only ever claimed FM 1-02.2 by implication.
                     */}
                    <Typography sx={{fontSize: '0.6rem', letterSpacing: '0.06em', color: 'text.secondary', mt: 0.15}}>
                        {specificationFilter === 'all' || specificationFilter === 'allThree'
                            ? ALL_SPECIFICATIONS.map(s => SPECIFICATION_LABEL[s]).join(' · ')
                            : SPECIFICATION_LABEL[specificationFilter]}
                    </Typography>
                </Box>
                <Tooltip title={hiddenGraphicCount > 0 ? `Filter graphics (${hiddenGraphicCount} hidden)` : 'Filter graphics'}>
                    <IconButton
                        size="small"
                        onClick={() => setFilterOpen(true)}
                        sx={{color: hiddenGraphicCount > 0 ? 'primary.main' : 'text.secondary', '&:hover': {color: 'primary.main'}}}
                    >
                        {/*
                         * A dot, not a count. Filtering to APP-06 hides 7 and filtering
                         * to FM-only hides 208, so a numeric badge renders "99+" for a
                         * filter that is working exactly as asked. The list already
                         * states how many graphics survive; the badge only needs to say
                         * that a filter is on.
                         */}
                        <Badge
                            variant="dot"
                            invisible={hiddenGraphicCount === 0}
                            color="primary"
                            sx={{'& .MuiBadge-badge': {minWidth: 6, height: 6}}}
                        >
                            <FilterAltIcon fontSize="small"/>
                        </Badge>
                    </IconButton>
                </Tooltip>
                <Tooltip title="Reset all graphics">
                    <IconButton size="small" onClick={onReset} sx={{color: 'text.secondary', '&:hover': {color: 'error.main'}}}>
                        <RestartAltIcon fontSize="small"/>
                    </IconButton>
                </Tooltip>
            </Box>

            <Box sx={{p: 1.5, pb: 1, flexShrink: 0}}>
                {/* Search input */}
                <TextField
                    size="small"
                    fullWidth
                    placeholder="Filter graphics…"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    InputProps={{
                        startAdornment: (
                            <InputAdornment position="start">
                                <SearchIcon sx={{fontSize: 16, color: 'text.secondary'}}/>
                            </InputAdornment>
                        ),
                        endAdornment: search ? (
                            <InputAdornment position="end">
                                <IconButton size="small" onClick={() => setSearch('')} sx={{color: 'text.secondary', p: 0.25}}>
                                    <ClearIcon sx={{fontSize: 14}}/>
                                </IconButton>
                            </InputAdornment>
                        ) : null,
                        sx: {fontSize: '0.8rem'},
                    }}
                />

                {/* Result count */}
                <Typography sx={{fontSize: '0.65rem', color: 'text.secondary', mt: 0.5, px: 0.25}}>
                    {filtered.length} graphic{filtered.length !== 1 ? 's' : ''}
                    {search && ` matching "${search}"`}
                </Typography>
            </Box>

            {/* Scrollable graphics list */}
            <Box
                ref={listRef}
                sx={{
                    flex: 1,
                    overflowY: 'auto',
                    '&::-webkit-scrollbar': {width: 4},
                    '&::-webkit-scrollbar-track': {background: 'transparent'},
                    '&::-webkit-scrollbar-thumb': {background: 'divider', borderRadius: 2},
                }}
            >
                {groups.map(([category, options]) => (
                    <Box key={category}>
                        {/* Category header */}
                        <Box sx={{
                            px: 1.5,
                            py: 0.5,
                            position: 'sticky',
                            top: 0,
                            zIndex: 1,
                            backgroundColor: 'background.default',
                            borderBottom: 1,
                            borderColor: 'divider',
                        }}>
                            <Typography sx={{
                                fontSize: '0.62rem',
                                fontWeight: 700,
                                letterSpacing: '0.1em',
                                textTransform: 'uppercase',
                                color: 'text.secondary',
                            }}>
                                {category}
                                <Box component="span" sx={{color: 'text.disabled', fontWeight: 400, ml: 0.75}}>
                                    ({options.length})
                                </Box>
                            </Typography>
                        </Box>

                        {/* Items */}
                        {options.map(opt => {
                            const isSelected = selected?.value === opt.value;
                            const thumbnail = graphicThumbnailUrl(opt.value, drawnAs.get(opt.value) ?? resolveStandard(opt.value), thumbnailInk);
                            return (
                                <Box
                                    key={opt.value}
                                    onClick={() => handleSelect(opt)}
                                    sx={{
                                        px: 1.5,
                                        py: '5px',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 0.75,
                                        backgroundColor: isSelected
                                            ? (theme) => theme.palette.mode === 'dark' ? '#0d2818' : '#dafbe1'
                                            : 'transparent',
                                        borderLeft: isSelected ? '2px solid' : '2px solid transparent',
                                        borderLeftColor: isSelected ? 'primary.main' : 'transparent',
                                        '&:hover': {
                                            backgroundColor: isSelected
                                                ? (theme) => theme.palette.mode === 'dark' ? '#0d2818' : '#dafbe1'
                                                : 'action.hover',
                                        },
                                    }}
                                >
                                    {/* Empty alt: the name is in the same row. */}
                                    <Box
                                        component="img"
                                        src={thumbnail}
                                        alt=""
                                        loading="lazy"
                                        sx={{
                                            width: THUMBNAIL_WIDTH_PX,
                                            height: THUMBNAIL_HEIGHT_PX,
                                            flex: 'none',
                                            objectFit: 'contain',
                                            bgcolor: thumbnailInk.halo,
                                            borderRadius: 0.5,
                                            visibility: thumbnail ? 'visible' : 'hidden',
                                        }}
                                    />
                                    <Typography sx={{
                                        fontSize: '0.78rem',
                                        flexGrow: 1,
                                        color: opt.isNew ? '#ff5900' : isSelected ? 'text.primary' : 'text.primary',
                                        fontWeight: isSelected ? 600 : 400,
                                        lineHeight: 1.3,
                                    }}>
                                        {opt.label}
                                    </Typography>
                                    <StandardTag standard={drawnAs.get(opt.value)!} specifications={opt.specifications}/>
                                    {opt.isNew && (
                                        <Typography sx={{
                                            fontSize: '0.55rem',
                                            fontWeight: 700,
                                            color: '#ff5900',
                                            opacity: 0.75,
                                            letterSpacing: '0.05em',
                                        }}>
                                            NEW
                                        </Typography>
                                    )}
                                </Box>
                            );
                        })}
                    </Box>
                ))}

                {filtered.length === 0 && (
                    <Box sx={{px: 2, py: 3, textAlign: 'center'}}>
                        <Typography sx={{fontSize: '0.78rem', color: 'text.disabled'}}>
                            No graphics match "{search}"
                        </Typography>
                    </Box>
                )}
            </Box>

            {/* Selected graphic info + actions */}
            <Box sx={{
                borderTop: 1,
                borderColor: 'divider',
                p: 1.5,
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
            }}>
                {/* Selected name + chips */}
                {selected ? (
                    <Box>
                        <Typography sx={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            color: selected.isNew ? '#ffd700' : 'text.primary',
                            mb: 0.5,
                        }}>
                            {selected.label}
                        </Typography>
                        <Box sx={{display: 'flex', gap: 0.5, flexWrap: 'wrap'}}>
                            <Tooltip title={`Defined in ${selected.specifications.map(sp => SPECIFICATION_LABEL[sp]).join(', ')}. The settings' standards order picks the version drawn.`}>
                                <Chip
                                    data-testid="drawn-as"
                                    label={`Drawn as ${drawnAs.get(selected.value)}`}
                                    size="small"
                                    sx={{fontSize: '0.65rem', height: 18, border: 1, borderColor: 'divider', backgroundColor: 'action.selected'}}
                                />
                            </Tooltip>
                            {selected.isNew && (
                                <Chip label="NEW" size="small" sx={{
                                    fontSize: '0.6rem', fontWeight: 700, height: 18,
                                    backgroundColor: '#3a2e00', color: '#ffd700', border: '1px solid #9a7700',
                                }}/>
                            )}
                            {pointHint && (
                                <Chip
                                    icon={<InfoOutlinedIcon sx={{fontSize: '0.7rem !important'}}/>}
                                    label={pointHint}
                                    size="small"
                                    sx={{
                                        fontSize: '0.65rem', height: 18,
                                        backgroundColor: 'action.selected',
                                        color: 'text.secondary',
                                        border: 1,
                                        borderColor: 'divider',
                                        '& .MuiChip-icon': {color: 'text.secondary'},
                                    }}
                                />
                            )}
                        </Box>
                    </Box>
                ) : (
                    <Typography sx={{fontSize: '0.75rem', color: 'text.disabled'}}>
                        Select a graphic from the list above
                    </Typography>
                )}

                {/* What a click does now, in place of the Add Graphic and Edit buttons. */}
                <Box
                    data-testid="draw-hint"
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 0.75,
                        px: 1,
                        py: 0.75,
                        borderRadius: 1,
                        fontSize: '0.72rem',
                        color: isDrawing ? 'primary.main' : 'text.secondary',
                        outline: isDrawing ? '1px solid' : 'none',
                        outlineColor: 'primary.main',
                    }}
                >
                    {isDrawing && <AddCircleOutlineIcon sx={{fontSize: 16, flexShrink: 0}}/>}
                    <Box sx={{flex: 1}}>
                        {!capabilities.draw
                            ? capabilities.unsupportedReason ?? 'This map cannot draw.'
                            : isDrawing
                            ? 'Click the map to place points. Esc cancels.'
                            : capabilities.edit
                            ? 'Click a graphic in the list to draw it. Click one on the map to edit it.'
                            : 'Click a graphic in the list to draw it.'}
                    </Box>
                    {isDrawing && (
                        <Button size="small" onClick={onCancelDrawing} sx={{textTransform: 'none', minWidth: 0, py: 0, fontSize: '0.72rem'}}>
                            Cancel
                        </Button>
                    )}
                </Box>

                <Divider/>

                {/* Sample gallery — draws one of every proven graphic for a visual sweep */}
                <Box>
                    <Typography sx={{
                        fontSize: '0.65rem',
                        fontWeight: 700,
                        letterSpacing: '0.1em',
                        textTransform: 'uppercase',
                        color: 'text.secondary',
                        mb: 0.5,
                    }}>
                        Sample Gallery
                    </Typography>
                    {/* Draw the whole catalog at one hostility — a one-click check
                        that hostility rendering works everywhere it should. Graphics
                        without the field are drawn unchanged. */}
                    <Select
                        value={sampleHostility}
                        onChange={e => setSampleHostility(e.target.value as TacticalGraphicHostility | '')}
                        displayEmpty
                        size="small"
                        fullWidth
                        sx={{mb: 0.75, fontSize: '0.72rem'}}
                    >
                        <MenuItem value="" sx={{fontSize: '0.72rem'}}>Default hostility</MenuItem>
                        {Object.values(TacticalGraphicHostility).map(h => (
                            <MenuItem key={h} value={h} sx={{fontSize: '0.72rem'}}>{h}</MenuItem>
                        ))}
                    </Select>
                    <Box sx={{display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 0.75}}>
                        <Box
                            component="button"
                            onClick={() => onDrawSamples(sampleHostility || undefined, filtered.map(o => o.value))}
                            sx={{
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
                                py: 0.75, border: 1, borderColor: 'divider', borderRadius: 1, cursor: 'pointer',
                                backgroundColor: 'action.hover', color: 'text.primary',
                                fontSize: '0.72rem', fontWeight: 600,
                                '&:hover': {backgroundColor: 'primary.main', color: '#fff'},
                            }}
                        >
                            <GridViewIcon sx={{fontSize: 15}}/>
                            Draw samples
                        </Box>
                        <Box
                            component="button"
                            onClick={onClearAll}
                            sx={{
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                py: 0.75, border: 1, borderColor: 'divider', borderRadius: 1, cursor: 'pointer',
                                backgroundColor: 'transparent', color: 'text.secondary',
                                fontSize: '0.72rem', fontWeight: 600,
                                '&:hover': {backgroundColor: 'error.main', color: '#fff', borderColor: 'error.main'},
                            }}
                        >
                            Clear all
                        </Box>
                    </Box>
                </Box>

                {/* Save / load. Deliberately a file rather than localStorage: the point is
                    to be able to open the GeoJSON and see exactly what persisted. */}
                <Box>
                    <Typography sx={{
                        fontSize: '0.65rem',
                        fontWeight: 700,
                        letterSpacing: '0.1em',
                        textTransform: 'uppercase',
                        color: 'text.secondary',
                        mb: 0.5,
                    }}>
                        Graphics Layer
                    </Typography>
                    <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0.75}}>
                        <Box
                            component="button"
                            onClick={(event: React.MouseEvent<HTMLElement>) => (exportFormats?.length ? setExportMenu(event.currentTarget) : onExportGeoJson())}
                            sx={{
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
                                py: 0.75, border: 1, borderColor: 'divider', borderRadius: 1, cursor: 'pointer',
                                backgroundColor: 'action.hover', color: 'text.primary',
                                fontSize: '0.72rem', fontWeight: 600,
                                '&:hover': {backgroundColor: 'primary.main', color: '#fff'},
                            }}
                        >
                            <FileDownloadIcon sx={{fontSize: 15}}/>
                            Export
                        </Box>
                        <Menu anchorEl={exportMenu} open={!!exportMenu} onClose={() => setExportMenu(null)}>
                            <MenuItem dense onClick={() => { setExportMenu(null); onExportGeoJson(); }}>GeoJSON</MenuItem>
                            {exportFormats?.map(format => (
                                <MenuItem key={format.label} dense onClick={() => { setExportMenu(null); format.run(); }}>{format.label}</MenuItem>
                            ))}
                        </Menu>
                        <Box
                            component="button"
                            onClick={() => importInputRef.current?.click()}
                            sx={{
                                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
                                py: 0.75, border: 1, borderColor: 'divider', borderRadius: 1, cursor: 'pointer',
                                backgroundColor: 'action.hover', color: 'text.primary',
                                fontSize: '0.72rem', fontWeight: 600,
                                '&:hover': {backgroundColor: 'primary.main', color: '#fff'},
                            }}
                        >
                            <FileUploadIcon sx={{fontSize: 15}}/>
                            Import
                        </Box>
                    </Box>
                    <input
                        ref={importInputRef}
                        type="file"
                        accept=".geojson,.json,application/geo+json,application/json"
                        style={{display: 'none'}}
                        onChange={e => {
                            const file = e.target.files?.[0];
                            // Reset first, or picking the same file twice fires no change event.
                            e.target.value = '';
                            if (file) onImportGeoJson(file);
                        }}
                    />
                </Box>
            </Box>
        </Paper>

        {/* Specification + category filter modal */}
        <Dialog
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            maxWidth="xs"
            fullWidth
            PaperProps={{sx: {borderRadius: 1}}}
        >
            <DialogTitle sx={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', pb: 1, pr: 1}}>
                <Typography sx={{fontSize: '0.875rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase'}}>
                    Filter Graphics
                </Typography>
                <IconButton onClick={() => setFilterOpen(false)} size="small" sx={{color: 'text.secondary', '&:hover': {color: 'text.primary'}}}>
                    <CloseIcon fontSize="small"/>
                </IconButton>
            </DialogTitle>

            <Divider/>

            <DialogContent sx={{pt: 1.5, pb: 2}}>
                <Typography sx={{fontSize: '0.7rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'text.secondary', mb: 0.5}}>
                    Specification
                </Typography>
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    fullWidth
                    value={specificationFilter}
                    onChange={(_, next) => {
                        // MUI hands back null when the active button is clicked again;
                        // keep the current filter rather than dropping to no selection.
                        if (next) setSpecificationFilter(next as SpecificationFilter);
                    }}
                    sx={{mb: 1}}
                >
                    {SPECIFICATION_FILTERS.map(({value, label, help}) => {
                        const count = ALL_OPTIONS.filter(o => matchesSpecificationFilter(o, value)).length;
                        return (
                            <Tooltip key={value} title={help}>
                                <ToggleButton value={value} sx={{fontSize: '0.68rem', py: 0.4, textTransform: 'none', whiteSpace: 'nowrap'}}>
                                    {label}
                                    <Box component="span" sx={{ml: 0.5, fontSize: '0.6rem', color: 'text.disabled'}}>
                                        {count}
                                    </Box>
                                </ToggleButton>
                            </Tooltip>
                        );
                    })}
                </ToggleButtonGroup>

                <Divider sx={{my: 1}}/>

                <Typography sx={{fontSize: '0.7rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'text.secondary', mb: 0.5}}>
                    Category
                </Typography>
                <Box sx={{display: 'flex', gap: 1, mb: 1.5}}>
                    <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setEnabledCategories(new Set(ALL_CATEGORIES))}
                        sx={{fontSize: '0.7rem', py: 0.25, borderColor: 'primary.dark', color: 'primary.main'}}
                    >
                        Select All
                    </Button>
                    <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setEnabledCategories(new Set())}
                        sx={{fontSize: '0.7rem', py: 0.25, borderColor: 'divider', color: 'text.secondary'}}
                    >
                        Deselect All
                    </Button>
                </Box>
                <FormGroup>
                    {ALL_CATEGORIES.map(cat => {
                        /*
                         * **Counted against the specification filter directly above it.**
                         * This read `ALL_OPTIONS`, so switching to "APP-06 only" narrowed
                         * the list while every category still advertised its full total —
                         * the dialog contradicted itself, and a category that had become
                         * empty still showed a number worth clicking.
                         */
                        const count = ALL_OPTIONS.filter(
                            o => o.category === cat && matchesSpecificationFilter(o, specificationFilter),
                        ).length;
                        return (
                            <FormControlLabel
                                key={cat}
                                control={
                                    <Checkbox
                                        size="small"
                                        checked={enabledCategories.has(cat)}
                                        onChange={(_, checked) => {
                                            setEnabledCategories(prev => {
                                                const next = new Set(prev);
                                                if (checked) next.add(cat); else next.delete(cat);
                                                return next;
                                            });
                                        }}
                                        sx={{py: 0.25, color: 'text.disabled', '&.Mui-checked': {color: 'primary.main'}}}
                                    />
                                }
                                label={
                                    <Typography sx={{fontSize: '0.78rem', color: 'text.primary', lineHeight: 1.4}}>
                                        {cat}
                                        <Box component="span" sx={{ml: 0.75, fontSize: '0.65rem', color: 'text.disabled'}}>
                                            ({count})
                                        </Box>
                                    </Typography>
                                }
                            />
                        );
                    })}
                </FormGroup>
            </DialogContent>
        </Dialog>
        </>
    );
};

/** Returns a human-readable point-count hint for a graphic. */
function getPointHint(name: TacticalGraphicName): string | null {
    const twoPoint: TacticalGraphicName[] = [
        TacticalGraphicName.Bridge, TacticalGraphicName.Gap, TacticalGraphicName.AssaultCrossing,
        TacticalGraphicName.FordEasy, TacticalGraphicName.FordDifficult,
        TacticalGraphicName.TacticalBlock, TacticalGraphicName.Breach, TacticalGraphicName.Bypass,
        TacticalGraphicName.Canalize, TacticalGraphicName.Clear, TacticalGraphicName.TacticalDisrupt,
        TacticalGraphicName.Penetration,
        TacticalGraphicName.Delay, TacticalGraphicName.Withdraw, TacticalGraphicName.WithdrawUnderPressure,
        TacticalGraphicName.Disengage,
        TacticalGraphicName.Retirement,
        TacticalGraphicName.ForwardPassageOfLines, TacticalGraphicName.RearwardPassageOfLines,
        TacticalGraphicName.FerryCrossing, TacticalGraphicName.PassageLane,
        TacticalGraphicName.TacticalFix,
        // Table 5-19 obstacle effects — drawn exactly like the mission tasks above.
        TacticalGraphicName.Block, TacticalGraphicName.Disrupt, TacticalGraphicName.Fix,
        TacticalGraphicName.AttackByFire, TacticalGraphicName.SupportByFire,
        TacticalGraphicName.Exfiltrate,
        TacticalGraphicName.ReliefInPlace,
        // The convoys: "point 1 defines the tip of the arrowhead and point 2 defines the
        // rear of the symbol", and the symbol "varies only in length". @see convoyPaints
        TacticalGraphicName.MovingConvoy, TacticalGraphicName.HaltedConvoy,
    ];
    // Placed, not drawn: one click drops a fixed-size badge.
    const onePoint: TacticalGraphicName[] = [
        TacticalGraphicName.Destroy, TacticalGraphicName.Interdict,
        TacticalGraphicName.Neutralize, TacticalGraphicName.Suppress,
    ];
    if (onePoint.includes(name)) return '1 point (click to place)';
    // A rectangular zone is two anchor points and a width: the clicks set the length and
    // the orientation, and the third handle sets the width. @see RectangularArea
    if (isRectangular(name)) return '2 points (then drag the width)';
    if (twoPoint.includes(name)) return '2 points';
    // Both are the same three-point V: a vertex and two arrowhead tips, in APP-06's own
    // numbering. @see SWAP_FIRST_TWO
    if (isFieldOfFire(name) || name === TacticalGraphicName.SearchArea) return '3 points';
    // 343100: the tip, the end of the symbol, and the length of its four angled lines.
    // @see exploitationAnchors
    if (name === TacticalGraphicName.Exploitation) return '3 points';

    if (name.endsWith('Irregular') ||
        name === TacticalGraphicName.LimitedAccessArea ||
        name === TacticalGraphicName.SmokeObscurant ||
        name === TacticalGraphicName.GroupOrSeriesOfTargets) {
        return '3+ points (polygon)';
    }
    if (name.endsWith('Circular') ||
        name === TacticalGraphicName.Secure || name === TacticalGraphicName.Isolate ||
        name === TacticalGraphicName.AreaDefense ||
        name === TacticalGraphicName.Ambush ||
        name === TacticalGraphicName.MovementToContact ||
        name === TacticalGraphicName.Pursuit ||
        name === TacticalGraphicName.BaseDefenseZone ||
        name === TacticalGraphicName.TacticalTurn ||
        name === TacticalGraphicName.Turn ||
        name === TacticalGraphicName.Envelopment ||
        name === TacticalGraphicName.WeaponSensorRangeFanSector ||
        name === TacticalGraphicName.WeaponSensorRangeFanCircular// ||
        // name === TacticalGraphicName.TargetReferencePoint ||
        // name === TacticalGraphicName.PointTarget ||
        /*name === TacticalGraphicName.FireSupportStation*/) {
        return '2 points (center → edge)';
    }
    return null;
}

export default MapControls;
