// The places of a person are kept on the person as places, a list of entries, each is { name, kind, fromYear, toYear, note, links }, name is a text that is not empty, kind is born, lived, died, buried or other, fromYear and toYear are whole years that are only there when they were given, a born, died or buried place is one event, so its year is kept in fromYear and it has no toYear, note is only there when it was written, and links is a list of web addresses, a person with no places has no such property, two entries are the same place when their names are the same without case, accents, extra spaces and the spaces around commas, so Zürich and ZURICH are one place everywhere, and so are Hackham,SA and Hackham, SA, a place name is read from right to left as a hierarchy, Hackham Cemetery, Hackham is a part of Hackham, the coordinates of places are kept apart from the people in placeCoordinates, by the key of the place, so they follow a place when it is renamed
let placeKinds = [`born`, `lived`, `died`, `buried`, `other`]
let placeKindLabels = {
	born : `Born`,
	lived : `Lived`,
	died : `Died`,
	buried : `Buried`,
	other : `Other`
}

// The kinds that are a single event and so have one year, the other kinds are spans with a first and a last year, and the order of placeKinds is also the order of a life, which is the order the island lists the places in
let singleEventPlaceKinds = [`born`, `died`, `buried`]

// The place names that the suggestions under the name box offer right now, counted from the top, so a click knows which one it is
let placeSuggestionNames = []

// The places that the search results show right now, counted from the top, so a click on one knows which place it is
let placeSearchMatches = []

// A place name as it is saved, the parts between the commas are trimmed, the spaces inside them are made one, empty parts are dropped and every comma is followed by one space, so Hackham ,  SA and Hackham,SA are written Hackham, SA, nothing else is changed, the case stays as it was typed
function normalizePlaceName(text) {
	return `${text ?? ``}`
		.split(`,`)
		.map((segment) => segment.replace(/\s+/g, ` `).trim())
		.filter((segment) => segment != ``)
		.join(`, `)
}

// The key that says two names are one place, the name as it is saved without case and accents
function getPlaceKey(name) {
	return normalizeNameText(normalizePlaceName(name))
}

// The parts of a name from the most specific to the broadest, Hackham Cemetery, Hackham, South Australia is Hackham Cemetery, Hackham and South Australia
function getPlaceSegments(name) {
	return normalizePlaceName(name).split(`, `).filter((segment) => segment != ``)
}

// The broader places above a name, nearest first, Hackham Cemetery, Hackham, South Australia has Hackham, South Australia and then South Australia
function getPlaceAncestorNames(name) {
	let segments = getPlaceSegments(name)

	return segments.slice(1).map((segment, index) => segments.slice(index + 1).join(`, `))
}

// The coordinates of places, from the key of the place to { lat, lng, source, approximate, resolvedFrom, displayName, hierarchy }, source is manual for a pin that was placed by hand and geocoded for one that was looked up, approximate and resolvedFrom are only there when the place was put on a broader place because nothing more exact was found, displayName is what the geocoder called the spot and hierarchy lists the broader places of the name, the dictionary has no prototype so no key can be mistaken for something else, it is kept in the browser and goes into the export file next to the people, a pin by hand is never replaced by a looked up one
let placeCoordinateSources = [`manual`, `geocoded`]
let placeCoordinatesStorageKey = `placeCoordinates`
let placeCoordinates = Object.create(null)

function getPlaceCoordinateRank(entry) {
	return entry.source == `manual` ? 3 : entry.approximate ? 1 : 2
}

// One entry made safe, the answer is null when there is no usable position, the numbers are cut to six decimals, which is about a tenth of a metre, and the parts are always in the same order
function sanitizePlaceCoordinateEntry(rawEntry) {
	if(!isPlainObject(rawEntry) || !Number.isFinite(rawEntry.lat) || !Number.isFinite(rawEntry.lng) || Math.abs(rawEntry.lat) > 90 || Math.abs(rawEntry.lng) > 180){
		return null
	}

	let resolvedFrom = typeof rawEntry.resolvedFrom == `string` ? normalizePlaceName(rawEntry.resolvedFrom) : ``
	let displayName = typeof rawEntry.displayName == `string` ? rawEntry.displayName.trim().slice(0, 300) : ``
	let hierarchy = (Array.isArray(rawEntry.hierarchy) ? rawEntry.hierarchy : [])
		.filter((ancestorName) => typeof ancestorName == `string`)
		.map(normalizePlaceName)
		.filter((ancestorName) => ancestorName != ``)
		.slice(0, 8)

	return {
		lat : Math.round(rawEntry.lat * 1000000) / 1000000,
		lng : Math.round(rawEntry.lng * 1000000) / 1000000,
		source : placeCoordinateSources.includes(rawEntry.source) ? rawEntry.source : `geocoded`,
		...(rawEntry.approximate === true ? { approximate : true } : {}),
		...(resolvedFrom == `` ? {} : { resolvedFrom : resolvedFrom }),
		...(displayName == `` ? {} : { displayName : displayName }),
		...(hierarchy.length == 0 ? {} : { hierarchy : hierarchy })
	}
}

// A whole dictionary made safe, the keys are written the way a key is always written, so a file made with other spacing still lands on the right places, and when two keys become one the better position stays
function sanitizePlaceCoordinates(rawCoordinates) {
	let cleanedCoordinates = Object.create(null)

	if(!isPlainObject(rawCoordinates)){
		return cleanedCoordinates
	}

	for(let [rawKey, rawEntry] of Object.entries(rawCoordinates)){
		let placeKey = getPlaceKey(rawKey)
		let entry = sanitizePlaceCoordinateEntry(rawEntry)

		if(placeKey == `` || !entry){
			continue
		}

		if(!cleanedCoordinates[placeKey] || getPlaceCoordinateRank(entry) > getPlaceCoordinateRank(cleanedCoordinates[placeKey])){
			cleanedCoordinates[placeKey] = entry
		}
	}

	return cleanedCoordinates
}

function loadPlaceCoordinates() {
	try {
		return sanitizePlaceCoordinates(appStorage.get(placeCoordinatesStorageKey) ?? {})
	} catch {
		return Object.create(null)
	}
}

// A full browser must not stop a place from being used, the coordinates are then only kept until the page is closed
function savePlaceCoordinates() {
	try {
		appStorage.set(placeCoordinatesStorageKey, { ...placeCoordinates })
	} catch {
		// nothing to do, the coordinates are still in memory
	}
}

function getPlaceCoordinate(name) {
	return placeCoordinates[getPlaceKey(name)] ?? null
}

// Puts a position on a place and saves it at once, nothing is saved when the position is not usable
function setPlaceCoordinate(name, entry) {
	let cleanedEntry = sanitizePlaceCoordinateEntry(entry)
	let placeKey = getPlaceKey(name)

	if(placeKey == `` || !cleanedEntry){
		return
	}

	placeCoordinates[placeKey] = cleanedEntry

	savePlaceCoordinates()
}

// A year is a whole number from 0 to 9999, a year typed as text is understood as well, anything else is no year
function sanitizePlaceYear(value) {
	let year = typeof value == `string` && value.trim() != `` ? Number(value) : value

	return Number.isInteger(year) && year >= 0 && year <= 9999 ? year : null
}

// One place made safe, the answer is null for a place with no name, a kind that does not exist becomes other, and the parts that are not given are left out, the parts are always in the same order so a place that is already safe is never changed
function sanitizePlace(place) {
	let name = typeof place.name == `string` ? normalizePlaceName(place.name) : ``

	if(name == ``){
		return null
	}

	let fromYear = sanitizePlaceYear(place.fromYear)
	let toYear = sanitizePlaceYear(place.toYear)
	let hasNote = typeof place.note == `string` && place.note.trim() != ``

	return {
		name : name,
		kind : placeKinds.includes(place.kind) ? place.kind : `other`,
		...(fromYear == null ? {} : { fromYear : fromYear }),
		...(toYear == null ? {} : { toYear : toYear }),
		...(hasNote ? { note : place.note.trim() } : {}),
		...(hasNote ? buildSourceEntriesField(place.note, place.sourceEntries, place.sourceAddedAt) : {}),
		links : sanitizeLinks(place)
	}
}

// What was said about an event of a place is kept on the person under a key that holds the key of the place, when the key of a place changes, because the name was written another way or the place was renamed, the keys follow, or the events would lose what was said about them, a key is place:kind:placeKey:year or burial:placeKey
function migrateEventSignificancePlaceKey(person, oldKey, newKey) {
	if(!isPlainObject(person.eventSignificance) || oldKey == newKey){
		return
	}

	for(let significanceKey of Object.keys(person.eventSignificance)){
		let renamedKey = significanceKey

		if(significanceKey == `burial:${oldKey}`){
			renamedKey = `burial:${newKey}`
		} else if(significanceKey.startsWith(`place:`)){
			let kindEnd = significanceKey.indexOf(`:`, `place:`.length)
			let rest = kindEnd == -1 ? `` : significanceKey.slice(kindEnd + 1)

			if(rest.startsWith(`${oldKey}:`)){
				renamedKey = `${significanceKey.slice(0, kindEnd + 1)}${newKey}${rest.slice(oldKey.length)}`
			}
		}

		if(renamedKey != significanceKey){
			person.eventSignificance[renamedKey] = person.eventSignificance[significanceKey]

			delete person.eventSignificance[significanceKey]
		}
	}
}


// Every place that is used by anyone, found by its normalised name, each one once, with the name as it was first written and everyone who has it, the people are looked at in the order of their ids so the answer never changes between two calls
function getPlaceIndex() {
	let placeIndex = new Map()

	for(let [personId, person] of Object.entries(persons)){
		for(let place of getPlaceEntries(person)){
			let placeKey = getPlaceKey(place.name)

			if(placeKey == ``){
				continue
			}

			if(!placeIndex.has(placeKey)){
				placeIndex.set(placeKey, {
					key : placeKey,
					name : place.name,
					personIds : new Set()
				})
			}

			placeIndex.get(placeKey).personIds.add(Number(personId))
		}
	}

	return placeIndex
}

// The years of a place as they are shown, two different years are a span, one year or two equal years are that year, and no year is an empty text, the separator is what goes between the two years of a span
function getPlaceYearsText(place, separator) {
	let years = singleEventPlaceKinds.includes(place.kind) ? [place.fromYear ?? place.toYear].filter((year) => year != null) : [place.fromYear, place.toYear].filter((year) => year != null)

	if(years.length == 0){
		return ``
	}

	return years.length == 2 && years[0] != years[1] ? `${years[0]}${separator}${years[1]}` : `${years[0]}`
}

// The links of a place are small badges with the host name, a web address opens in a new tab and anything else is shown as typed, clicking a badge must not also open the place
function buildPlaceLinksHtml(links) {
	return links
		.map((link) => isWebAddress(link)
			? `<a class="link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${escapeHtml(getLinkLabel(link))}</a>`
			: `<span class="link">${escapeHtml(link)}</span>`)
		.join(``)
}

// The order of a life, born, then lived by the year it started, then died, then buried, then other, a lived place with no start year goes after the ones that have one, and places that are level stay in the order they were entered, the places are sorted here and not in the data, so the position of a place in the data never changes and the keyboard still opens the right entry
function comparePlacesByLifeStage(firstEntry, secondEntry) {
	let kindDifference = placeKinds.indexOf(firstEntry.place.kind) - placeKinds.indexOf(secondEntry.place.kind)

	if(kindDifference != 0){
		return kindDifference
	}

	if(firstEntry.place.kind == `lived`){
		return (firstEntry.place.fromYear ?? 10000) - (secondEntry.place.fromYear ?? 10000) || firstEntry.storedIndex - secondEntry.storedIndex
	}

	return firstEntry.storedIndex - secondEntry.storedIndex
}

// The kind of a unified event is read from its title, Born, Lived, Died and Buried are the kinds of a life, any other title is the kind other, so a custom title like Joined the army is an event of the kind other
function getEventPlaceKind(event) {
	let titleKey = normalizeNameText(event?.title ?? ``)

	return placeKinds.includes(titleKey) && titleKey != `other` ? titleKey : `other`
}

// The events of a person that have a place, and the partner links that have a place, a marriage, written as the entries that the map, the audit, the search and the place connections read, { name, kind, title, fromYear, toYear, note, sourceEntries, links, eventId, event }, the places are no longer kept apart, a place is a part of a life event or of a marriage, so this is only a view and changing an entry changes nothing, the rename of a place writes to the event or the partner link that is in event
function getPlaceEntries(person) {
	let entries = (person?.customEvents ?? [])
		.filter((event) => typeof event.place == `string` && event.place != ``)
		.map((event) => ({
			name : event.place,
			kind : getEventPlaceKind(event),
			title : event.title,
			...(event.date?.year == null ? {} : { fromYear : event.date.year }),
			...(event.endDate?.year == null ? {} : { toYear : event.endDate.year }),
			...(event.note ? { note : event.note } : {}),
			sourceEntries : event.sourceEntries ?? [],
			links : event.links ?? [],
			eventId : event.id,
			event : event
		}))

	for(let entry of person?.relations?.partners ?? []){
		for(let variant of entry.variants ?? []){
			if(variant.isAutoInferred || typeof variant.place != `string` || variant.place == ``){
				continue
			}

			entries.push({
				name : variant.place,
				kind : `other`,
				title : variant.subtype == `married` ? `Married` : `Partnered`,
				...(variant.date?.year == null ? {} : { fromYear : variant.date.year }),
				...(variant.endDate?.year == null ? {} : { toYear : variant.endDate.year }),
				...(variant.note ? { note : variant.note } : {}),
				sourceEntries : variant.sourceEntries ?? [],
				links : variant.links ?? [],
				eventId : null,
				event : variant
			})
		}
	}

	return entries
}

// The events of a person that are the birth or the death, the ones titled Born or Died, they hold the place of the birth and of the death, and they follow the date of the header
function getAnchorEvents(person, kind) {
	return (person?.customEvents ?? []).filter((event) => getEventPlaceKind(event) == kind)
}

// The place text of the birth or the death for the dialog of the dates, the first place that is written
function getAnchorPlaceText(person, kind) {
	return getAnchorEvents(person, kind).find((event) => event.place)?.place ?? ``
}

// Writes the place of the birth or the death, a place is written on the first event that has one, or on a new event titled Born or Died, an empty place takes it off and an event that has nothing left, no date, no source, is removed
function setAnchorPlace(person, kind, placeText) {
	let placeName = normalizePlaceName(placeText)
	let anchorEvents = getAnchorEvents(person, kind)
	let anchorEvent = anchorEvents.find((event) => event.place) ?? anchorEvents[0]

	if(placeName != ``){
		if(anchorEvent){
			anchorEvent.place = placeName
		} else {
			person.customEvents = [...(person.customEvents ?? []), {
				id : generateLifeEventId(),
				title : kind == `born` ? `Born` : `Died`,
				place : placeName,
				links : []
			}]
		}

		return
	}

	for(let event of anchorEvents){
		delete event.place
	}

	person.customEvents = (person.customEvents ?? []).filter((event) => !anchorEvents.includes(event) || event.date || event.endDate || event.note || (event.links ?? []).length > 0)

	if(person.customEvents.length == 0){
		delete person.customEvents
	}
}

// The older version kept places apart on the person, each is moved into the life events once, when the page starts and when a file is imported, a place becomes an event with a title (Born, Lived, Died, Buried or Other), the year or years as dates, the place name, the source and its time, nothing is lost and a person with no places property is not touched, what was said about the significance of a place event follows the new event
function sanitizePlaces(person) {
	if(person.places === undefined){
		return
	}

	let customEvents = Array.isArray(person.customEvents) ? person.customEvents : []
	let usedIds = new Set(customEvents.filter(isPlainObject).map((customEvent) => customEvent.id))

	for(let rawPlace of Array.isArray(person.places) ? person.places : []){
		if(!isPlainObject(rawPlace)){
			continue
		}

		let place = sanitizePlace(rawPlace)

		if(!place){
			continue
		}

		let id = generateLifeEventId()

		while(usedIds.has(id)){
			id = generateLifeEventId()
		}

		usedIds.add(id)

		let isSingleEvent = singleEventPlaceKinds.includes(place.kind)
		let startYear = isSingleEvent ? place.fromYear ?? place.toYear ?? null : place.fromYear ?? null

		// The place of a birth or a death follows the date of the header, so the year it was written with is only kept when the person has no such date
		if(place.kind == `born` || place.kind == `died`){
			let headerDate = null

			try {
				headerDate = getPreferredDate(person, place.kind == `born` ? `birth` : `death`)
			} catch {
				headerDate = null
			}

			if(headerDate?.year != null || (place.kind == `born` ? person.birth : person.death)?.year != null){
				startYear = null
			}
		}
		let endYear = isSingleEvent ? null : place.toYear ?? null

		if(isPlainObject(person.eventSignificance)){
			let placeYear = place.fromYear ?? place.toYear
			let oldKeys = [
				`place:${place.kind}:${normalizeNameText(place.name)}:${placeYear}`,
				`place:${place.kind}:${getPlaceKey(place.name)}:${placeYear}`,
				`burial:${normalizeNameText(place.name)}`,
				`burial:${getPlaceKey(place.name)}`,
				...(place.kind == `born` ? [`birth`] : place.kind == `died` ? [`death`] : [])
			]

			for(let oldKey of oldKeys){
				if(person.eventSignificance[oldKey] === false){
					person.eventSignificance[`custom:${id}`] = false

					if(oldKey != `birth` && oldKey != `death`){
						delete person.eventSignificance[oldKey]
					}
				}
			}
		}

		customEvents.push({
			id : id,
			title : place.kind == `other` ? `Other` : placeKindLabels[place.kind],
			date : startYear == null ? null : { year : startYear, month : null, day : null },
			...(endYear == null ? {} : { endDate : { year : endYear, month : null, day : null } }),
			place : place.name,
			...(place.note ? { note : place.note } : {}),
			...(place.note ? buildSourceEntriesField(place.note, place.sourceEntries, place.sourceAddedAt) : {}),
			links : place.links
		})
	}

	delete person.places

	if(customEvents.length > 0){
		person.customEvents = customEvents
	}
}

// The place names that the Place box of the event dialog offers, the places of the immediate relatives of the person come first and say Family, then the others in alphabetical order, a name that is already typed in full is not offered again, and the number of people who use it is shown
function getFamilyPlaceKeys(personId) {
	let familyPlaceKeys = new Set()

	for(let role of [`parents`, `siblings`, `partners`, `children`]){
		for(let entry of persons[personId]?.relations?.[role] ?? []){
			let relative = entry.personId == null ? null : persons[Number(entry.personId)]

			if(!relative || Number(entry.personId) == Number(personId)){
				continue
			}

			for(let place of getPlaceEntries(relative)){
				familyPlaceKeys.add(getPlaceKey(place.name))
			}
		}
	}

	return familyPlaceKeys
}

// Every box that takes a place, the one of an event, of a birth or a death, and of a marriage, offers the places that already exist, the box and the list under it are the ones of the last box that was typed in
let placeSuggestionBox = {
	inputId : `lifeEventPlace`,
	suggestionsId : `lifeEventPlaceSuggestions`
}

function suggestPlaces(inputElement) {
	placeSuggestionBox = {
		inputId : inputElement.id,
		suggestionsId : inputElement.dataset.suggestions
	}

	renderPlaceSuggestions()
}

function renderPlaceSuggestions() {
	let suggestionsElement = document.getElementById(placeSuggestionBox.suggestionsId)
	let typedText = document.getElementById(placeSuggestionBox.inputId).value
	let typedKey = getPlaceKey(typedText)

	if(typedKey == ``){
		placeSuggestionNames = []
		suggestionsElement.innerHTML = ``

		return
	}

	let typedTerms = typedKey.split(` `)
	let familyPlaceKeys = getFamilyPlaceKeys(activeHistory.at(-1))

	// A place is a family place when a relative has it or has a place below it, so Bornholm, Denmark is one when a relative was born at Klemensker Church, Bornholm, Denmark, the places that are only a parent path, which nobody has exactly, are offered as well
	let isFamilyNode = (node) => [...familyPlaceKeys].some((familyKey) => familyKey == node.key || familyKey.endsWith(`, ${node.key}`))
	let suggestions = [...buildPlaceTree().values()]
		.filter((node) => node.key != typedKey && typedTerms.every((term) => node.key.includes(term)))
		.map((node) => ({
			name : node.name,
			personCount : node.totalPersonIds.size,
			isFamily : isFamilyNode(node)
		}))
		.sort((firstPlace, secondPlace) => Number(secondPlace.isFamily) - Number(firstPlace.isFamily) || secondPlace.personCount - firstPlace.personCount || firstPlace.name.localeCompare(secondPlace.name))
		.slice(0, 8)
	let highlightTerms = splitSearchTerms(typedText)

	placeSuggestionNames = suggestions.map((suggestion) => suggestion.name)
	suggestionsElement.innerHTML = suggestions
		.map((suggestion, index) => `<div class="entry person" data-place style="column-gap: .6em" onclick="choosePlaceSuggestion(${index})"><span class="text">${buildHighlightHtml(suggestion.name, highlightTerms)}</span><span class="meta" style="margin-inline-start: .6em">${[suggestion.isFamily ? `Family` : ``, suggestion.personCount == 0 ? `` : describeCount(suggestion.personCount, `person`, `people`)].filter((metaPart) => metaPart != ``).join(` \u00b7 `)}</span></div>`)
		.join(``)
}

// Choosing a place fills the box and tells the dialog that the box changed, then the list is closed
function choosePlaceSuggestion(index) {
	let suggestionName = placeSuggestionNames[index]

	if(suggestionName === undefined){
		return
	}

	let inputElement = document.getElementById(placeSuggestionBox.inputId)

	inputElement.value = suggestionName

	inputElement.dispatchEvent(new Event(`input`, { bubbles : true }))

	placeSuggestionNames = []
	document.getElementById(placeSuggestionBox.suggestionsId).innerHTML = ``
}

// Enter picks the first suggestion and never saves the dialog
function handlePlaceNameKey(event) {
	if(event.key != `Enter`){
		return
	}

	event.preventDefault()

	document.querySelector(`#${event.target.dataset.suggestions}>.entry[data-place]`)?.click()
}

// The year that a place is connected to a person, the year it started, else the year it ended, and when an event has no year at all the birth year of the person, so a person with no dated event still has a place in the order, nothing when there is no year anywhere
function getPlaceEventYear(place, person) {
	return place.fromYear ?? place.toYear ?? getPreferredDate(person, `birth`)?.year ?? null
}

// Every event of every person by the key of its place, found in one pass, an event is { personId, person, place, storedIndex, year }
function buildPlaceEventMap() {
	let eventMap = new Map()

	for(let [personId, person] of Object.entries(persons)){
		for(let [storedIndex, place] of (getPlaceEntries(person)).entries()){
			let placeKey = getPlaceKey(place.name)

			if(placeKey == ``){
				continue
			}

			if(!eventMap.has(placeKey)){
				eventMap.set(placeKey, [])
			}

			eventMap.get(placeKey).push({
				personId : Number(personId),
				person : person,
				place : place,
				storedIndex : storedIndex,
				year : getPlaceEventYear(place, person)
			})
		}
	}

	return eventMap
}

// The order of events at a place is the order of time, events with no year are last, events of one year go in the order of a life, born, lived, died, buried, other, and then by name, so the answer never changes between two calls
function comparePlaceEvents(firstEvent, secondEvent) {
	return (firstEvent.year ?? 10000) - (secondEvent.year ?? 10000)
		|| placeKinds.indexOf(firstEvent.place.kind) - placeKinds.indexOf(secondEvent.place.kind)
		|| getNameLabel(firstEvent.person).localeCompare(getNameLabel(secondEvent.person))
		|| firstEvent.personId - secondEvent.personId
		|| firstEvent.storedIndex - secondEvent.storedIndex
}

// The people of a list of events, in the order of their first event, each with the places of the person in time order, a person who has a place more than once is one row with every event
function buildPlaceConnectionsFromEvents(events) {
	let connectionByPersonId = new Map()

	for(let event of [...events].sort(comparePlaceEvents)){
		if(!connectionByPersonId.has(event.personId)){
			connectionByPersonId.set(event.personId, {
				personId : event.personId,
				person : event.person,
				places : [],
				year : event.year
			})
		}

		connectionByPersonId.get(event.personId).places.push(event.place)
	}

	return [...connectionByPersonId.values()]
}

// All the places as a tree, from the key of a place to { key, name, segments, parentKey, childKeys, personIds, isImplicit }, every place that someone has is in it, and so is every broader place above it, a broader place that nobody has is implicit and has no people of its own, the name of an implicit place is taken from the place below it
function buildPlaceTree() {
	let tree = new Map()
	let ensureNode = (name) => {
		let placeKey = getPlaceKey(name)

		if(!tree.has(placeKey)){
			tree.set(placeKey, {
				key : placeKey,
				name : name,
				segments : getPlaceSegments(name),
				parentKey : null,
				childKeys : new Set(),
				personIds : new Set(),
				totalPersonIds : new Set(),
				subPlaceCount : 0,
				isImplicit : true
			})
		}

		return tree.get(placeKey)
	}

	for(let place of getPlaceIndex().values()){
		let node = ensureNode(place.name)

		node.name = place.name
		node.segments = getPlaceSegments(place.name)
		node.personIds = place.personIds
		node.isImplicit = false

		let currentNode = node

		while(currentNode.segments.length > 1){
			let parentNode = ensureNode(currentNode.segments.slice(1).join(`, `))

			currentNode.parentKey = parentNode.key
			parentNode.childKeys.add(currentNode.key)
			currentNode = parentNode
		}
	}

	// The people of a place and of every place below it, each person once, totalPersonIds, and how many places below it that someone has, subPlaceCount, the personIds of a place are only the people who have exactly that place, the places are visited from the longest name to the shortest so everything below a place is added to it before the place is added to the one above it
	for(let node of [...tree.values()].sort((firstNode, secondNode) => secondNode.segments.length - firstNode.segments.length)){
		for(let personId of node.personIds){
			node.totalPersonIds.add(personId)
		}

		if(node.parentKey === null){
			continue
		}

		let parentNode = tree.get(node.parentKey)

		for(let personId of node.totalPersonIds){
			parentNode.totalPersonIds.add(personId)
		}

		parentNode.subPlaceCount += node.subPlaceCount + (node.isImplicit ? 0 : 1)
	}

	return tree
}

// A place and every place below it, the keys, the place itself first
function getPlaceSubtreeKeys(tree, placeKey) {
	let keys = []
	let pendingKeys = [placeKey]

	while(pendingKeys.length > 0){
		let key = pendingKeys.shift()

		if(!tree.has(key)){
			continue
		}

		keys.push(key)
		pendingKeys.push(...tree.get(key).childKeys)
	}

	return keys
}

// The places above the one on show as a trail from the broadest to the place itself, every part but the last jumps to that place, the names of the places that exist are used so the case is the one that is in use
function buildPlaceBreadcrumbHtml(name, tree) {
	let segments = getPlaceSegments(name)

	if(segments.length < 2){
		return ``
	}

	return segments
		.map((segment, index) => {
			let ancestorName = segments.slice(index).join(`, `)
			let node = tree.get(getPlaceKey(ancestorName))
			let shownName = node?.name ?? ancestorName
			let label = getPlaceSegments(shownName)[0] ?? segment

			return index == 0 ? `<span class="crumb current">${escapeHtml(label)}</span>` : `<span class="crumb" data-place-name="${escapeHtml(shownName)}" onclick="openPlaceCrumb(this)">${escapeHtml(label)}</span>`
		})
		.reverse()
		.join(`<span class="separator">\u203a</span>`)
}

function openPlaceCrumb(element) {
	openPlaceConnectionsDialog(element.dataset.placeName)
}

// The places below the one on show, the ones that have people of their own get a heading with the name relative to the place above them and their people in time order under it, a place that nobody has but that has places below it is not given a heading and its name is part of the names below, a heading can be closed to hide everything under it, they all start closed when there are many people below, the answer is the html and the number of people shown
function buildPlaceSubPlacesHtml(tree, eventMap, rootNode) {
	let hasPeopleByKey = new Map()
	let hasPeople = (node) => {
		if(!hasPeopleByKey.has(node.key)){
			hasPeopleByKey.set(node.key, node.personIds.size > 0 || [...node.childKeys].some((childKey) => hasPeople(tree.get(childKey))))
		}

		return hasPeopleByKey.get(node.key)
	}
	let parts = []
	let personCount = 0
	let headingIndexes = []
	let walk = (node, ancestorLength, depth) => {
		let childNodes = [...node.childKeys]
			.map((childKey) => tree.get(childKey))
			.filter(hasPeople)
			.sort((firstNode, secondNode) => firstNode.name.localeCompare(secondNode.name))

		for(let childNode of childNodes){
			if(childNode.personIds.size == 0){
				walk(childNode, ancestorLength, depth)

				continue
			}

			let connections = buildPlaceConnectionsFromEvents(eventMap.get(childNode.key) ?? [])
			let label = childNode.segments.slice(0, childNode.segments.length - ancestorLength).join(`, `)

			personCount += connections.length

			headingIndexes.push(parts.length)
			parts.push(`<div class="subHeading" data-depth="${depth}" data-place-name="${escapeHtml(childNode.name)}" style="--depth: ${depth - 1}" onclick="togglePlaceSubtree(this)"><span class="caret"></span><span class="label">${escapeHtml(label)}</span><span class="count">${describeCount(childNode.totalPersonIds.size, `person`, `people`)}</span><span class="open" onclick="openPlaceSubPlace(event, this)">open \u203a</span></div>`)

			for(let connection of connections){
				parts.push(buildPlaceConnectionHtml(connection).replace(`<div class="row"`, () => `<div class="row" data-depth="${depth + 1}" style="--depth: ${depth}"`))
			}

			walk(childNode, childNode.segments.length, depth + 1)
		}
	}

	walk(rootNode, rootNode.segments.length, 1)

	if(personCount > 12){
		for(let headingIndex of headingIndexes){
			parts[headingIndex] = parts[headingIndex].replace(`class="subHeading"`, `class="subHeading collapsed"`)
		}
	}

	return {
		html : parts.join(``),
		personCount : personCount
	}
}

// Shows what is open and hides what is under a heading that is closed, a row or a heading is hidden when it is deeper than the closed heading above it, and the display of a row is a flex, so a hidden row is hidden by the style of the dialog
function refreshPlaceSubtreeVisibility() {
	let hideBelowDepth = Infinity

	for(let element of document.querySelectorAll(`#placePeople > [data-depth]`)){
		let depth = Number(element.dataset.depth)

		if(depth > hideBelowDepth){
			element.hidden = true

			continue
		}

		hideBelowDepth = Infinity
		element.hidden = false

		if(element.classList.contains(`subHeading`) && element.classList.contains(`collapsed`)){
			hideBelowDepth = depth
		}
	}
}

function togglePlaceSubtree(headingElement) {
	headingElement.classList.toggle(`collapsed`)

	refreshPlaceSubtreeVisibility()
}

// A click on open goes to that place and does not also open or close the heading
function openPlaceSubPlace(event, element) {
	event.stopPropagation()

	openPlaceConnectionsDialog(element.closest(`.subHeading`).dataset.placeName)
}

// The place on show in the dialog, the map and the rename work on it
let placeConnectionsState = {
	name : ``
}

// Everyone who has a place with this name, then the places below it, a place is shown with the trail of broader places above it, the people are in the order of time, by the year of what connects them to the place, and the birth year when an event has no year, the line under each name says what the person did there and when, a person who has the place more than once gets all of them on the line, clicking a person closes the dialog and opens their page
function openPlaceConnectionsDialog(placeName) {
	let name = normalizePlaceName(placeName)
	let tree = buildPlaceTree()
	let eventMap = buildPlaceEventMap()
	let placeKey = getPlaceKey(name)
	let node = tree.get(placeKey)
	let shownName = node?.name ?? name
	let connections = buildPlaceConnectionsFromEvents(eventMap.get(placeKey) ?? [])
	let subPlaces = node ? buildPlaceSubPlacesHtml(tree, eventMap, node) : {
		html : ``,
		personCount : 0
	}
	let directHtml = connections.length > 0 ? connections.map(buildPlaceConnectionHtml).join(``) : `<div class="none">Nobody is connected to this place.</div>`

	placeConnectionsState.name = shownName

	document.getElementById(`placeConnectionsTitle`).textContent = shownName
	document.getElementById(`placeBreadcrumb`).innerHTML = buildPlaceBreadcrumbHtml(shownName, tree)
	document.getElementById(`placePeople`).innerHTML = subPlaces.personCount > 0 ? `${connections.length > 0 ? `<div class="sectionHeading">Direct / General</div>${directHtml}` : ``}<div class="sectionHeading">Sub-locations</div>${subPlaces.html}` : directHtml

	refreshPlaceSubtreeVisibility()
	closePlaceRename()

	if(!document.getElementById(`placeConnectionsDialog`).open){
		document.getElementById(`placeConnectionsDialog`).showModal()
	}
}

// What a rename or a merge would do, nothing is changed, the places that are the place itself are renamed, and when sub-places are included the places that end with the name as a part of a hierarchy as well, Hackham Cemetery, Hackham ends with Hackham, a place whose name would not change is left out, the changes are { place, person, personId, oldName, newName }, the moves are the same for the coordinates, from a key to a key, the keys of the dictionary are written lower case so they are compared as parts
function planPlaceRename(oldName, newName, shouldRenameSubPlaces) {
	let oldKeys = getPlaceSegments(oldName).map(normalizeNameText)
	let normalizedNewName = normalizePlaceName(newName)
	let getRenamedName = (segments, segmentKeys) => {
		let isExact = segmentKeys.length == oldKeys.length && segmentKeys.every((segmentKey, index) => segmentKey == oldKeys[index])
		let isBelow = shouldRenameSubPlaces && segmentKeys.length > oldKeys.length && oldKeys.every((oldKey, index) => segmentKeys[segmentKeys.length - oldKeys.length + index] == oldKey)

		if(isExact){
			return normalizedNewName
		}

		return isBelow ? normalizePlaceName([...segments.slice(0, segments.length - oldKeys.length), normalizedNewName].join(`, `)) : null
	}
	let changes = []
	let personIds = new Set()

	for(let [personId, person] of Object.entries(persons)){
		for(let place of getPlaceEntries(person)){
			let segments = getPlaceSegments(place.name)
			let renamedName = getRenamedName(segments, segments.map(normalizeNameText))

			if(renamedName !== null && renamedName != place.name){
				changes.push({
					place : place,
					person : person,
					personId : Number(personId),
					oldName : place.name,
					newName : renamedName
				})

				personIds.add(personId)
			}
		}
	}

	let moves = []

	for(let coordinateKey of Object.keys(placeCoordinates)){
		let segments = coordinateKey.split(`, `)
		let renamedName = getRenamedName(segments, segments)

		if(renamedName !== null && getPlaceKey(renamedName) != coordinateKey){
			moves.push({
				fromKey : coordinateKey,
				toKey : getPlaceKey(renamedName)
			})
		}
	}

	let newKey = getPlaceKey(normalizedNewName)

	return {
		changes : changes,
		moves : moves,
		personCount : personIds.size,
		isMerge : newKey != getPlaceKey(oldName) && getPlaceIndex().has(newKey)
	}
}

// The rename is done everywhere at once, every entry of every person is written with its new name, and what was said about the events follows the new key, a saved position goes with the place, and when the new name already has one the better one stays, a pin by hand over a looked up one, an exact one over one that was put on a broader place, and when they are as good the one that was already there stays
function applyPlaceRename(oldName, newName, shouldRenameSubPlaces) {
	let plan = planPlaceRename(oldName, newName, shouldRenameSubPlaces)

	for(let change of plan.changes){
		change.place.event.place = change.newName
	}

	for(let move of plan.moves){
		let movedEntry = placeCoordinates[move.fromKey]
		let existingEntry = placeCoordinates[move.toKey]

		delete placeCoordinates[move.fromKey]

		if(movedEntry && (!existingEntry || getPlaceCoordinateRank(movedEntry) > getPlaceCoordinateRank(existingEntry))){
			placeCoordinates[move.toKey] = movedEntry
		}
	}

	saveData()
	savePlaceCoordinates()

	return plan
}

function closePlaceRename() {
	document.getElementById(`placeRename`).hidden = true
}

// Opens or closes the rename box under the people, it starts with the name of the place, with the names of the other places to choose from when it is a merge, and the choice of sub-places is only there for a place that has some
function togglePlaceRename() {
	if(!isEditMode){
		return
	}

	let renameElement = document.getElementById(`placeRename`)

	if(!renameElement.hidden){
		closePlaceRename()

		return
	}

	let tree = buildPlaceTree()
	let node = tree.get(getPlaceKey(placeConnectionsState.name))

	renameElement.hidden = false

	document.getElementById(`placeRenameInput`).value = placeConnectionsState.name
	document.getElementById(`placeRenameSubPlacesRow`).hidden = !node || node.childKeys.size == 0
	document.getElementById(`placeRenameSubPlaces`).checked = true
	document.getElementById(`placeRenameOptions`).innerHTML = [...tree.values()]
		.filter((candidate) => !candidate.isImplicit && candidate.key != getPlaceKey(placeConnectionsState.name))
		.sort((firstNode, secondNode) => firstNode.name.localeCompare(secondNode.name))
		.slice(0, 300)
		.map((candidate) => `<option value="${escapeHtml(candidate.name)}"></option>`)
		.join(``)

	updatePlaceRenamePreview()

	document.getElementById(`placeRenameInput`).focus()
	document.getElementById(`placeRenameInput`).select()
}

// What the rename would do, in words, before it is done
function updatePlaceRenamePreview() {
	let newName = normalizePlaceName(document.getElementById(`placeRenameInput`).value)
	let issueElement = document.getElementById(`placeRenameIssue`)
	let previewElement = document.getElementById(`placeRenamePreview`)

	issueElement.textContent = ``
	previewElement.textContent = ``

	if(newName == `` || newName == placeConnectionsState.name){
		return
	}

	let plan = planPlaceRename(placeConnectionsState.name, newName, document.getElementById(`placeRenameSubPlaces`).checked)
	let existingPlace = getPlaceIndex().get(getPlaceKey(newName))
	let mergeText = plan.isMerge ? ` and merges them into \u201c${existingPlace.name}\u201d, which ${describeCount(existingPlace.personIds.size, `person has`, `people have`)} already` : ``

	previewElement.textContent = plan.changes.length == 0 ? `Nothing would change.` : `Renames ${describeCount(plan.changes.length, `entry`, `entries`)} of ${describeCount(plan.personCount, `person`, `people`)}${mergeText}.`
}

// Renames or merges the place everywhere, a name that is empty or is the same as it was is not done and says why, afterwards the dialog shows the place under its new name and the page is drawn again
function submitPlaceRename() {
	let newName = normalizePlaceName(document.getElementById(`placeRenameInput`).value)

	if(newName == ``){
		document.getElementById(`placeRenameIssue`).textContent = `\u26a0 A place needs a name.`

		return
	}

	if(newName == placeConnectionsState.name){
		document.getElementById(`placeRenameIssue`).textContent = `\u26a0 That is already the name of this place.`

		return
	}

	applyPlaceRename(placeConnectionsState.name, newName, document.getElementById(`placeRenameSubPlaces`).checked)
	openPlaceConnectionsDialog(newName)
	viewPerson()
}

function handlePlaceRenameKey(event) {
	if(event.key == `Enter`){
		event.preventDefault()

		submitPlaceRename()
	}
}


// One person of the place connections dialog
function buildPlaceConnectionHtml(connection) {
	let genderValue = getPreferredGender(connection.person)?.value ?? `unknown`
	let rolesText = connection.places
		.map((place) => {
			let yearsText = getPlaceYearsText(place, `\u2013`)

			return `${place.title ?? placeKindLabels[place.kind] ?? placeKindLabels.other}${yearsText == `` ? `` : ` \u00b7 ${yearsText}`}`
		})
		.join(`, `)

	return `<div class="row" onclick="openPlaceConnectionPerson(${connection.personId})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="top"><span class="name">${escapeHtml(getNameLabel(connection.person))}${buildPersonCueHtml(connection.person)}</span></span><span class="issue">${escapeHtml(rolesText)}</span>${buildPlaceConnectionSourcesHtml(connection)}</span></div>`
}

// The sources of the events of a connection at this place, each entry with its own grey moment under it, a click inside them does not also open the person
function buildPlaceConnectionSourcesHtml(connection) {
	let sourcesHtml = connection.places
		.filter((place) => place.note)
		.map((place) => buildNoteHtml(place.note, place.sourceEntries))
		.join(``)

	return sourcesHtml == `` ? `` : `<span class="sources" onclick="event.stopPropagation()">${sourcesHtml}</span>`
}

function closePlaceConnections() {
	document.getElementById(`placeConnectionsDialog`).close()
}

function openPlaceConnectionPerson(personId) {
	closePlaceConnections()
	viewPerson(personId)
}

// A name as the words it is made of, without case, accents, punctuation and extra spaces, so St. Kilda and St Kilda are the same words and Adelaide, SA is the words Adelaide and SA
function getPlaceWords(placeName) {
	return normalizeNameText(placeName).replace(/[^\p{L}\p{N}\s]/gu, ` `).split(/\s+/).filter((word) => word != ``)
}

// A short word is an abbreviation of a longer one when it starts with the same letter and its letters are found in the longer one in the same order, so nth is an abbreviation of north, st of street and mt of mount
function isPlaceWordAbbreviation(shortWord, longWord) {
	if(shortWord.length < 2 || shortWord.length >= longWord.length || shortWord[0] != longWord[0]){
		return false
	}

	let longIndex = 0

	for(let letter of shortWord){
		longIndex = longWord.indexOf(letter, longIndex)

		if(longIndex == -1){
			return false
		}

		longIndex += 1
	}

	return true
}

function arePlaceWordsCompatible(firstWord, secondWord) {
	return firstWord == secondWord || isPlaceWordAbbreviation(firstWord, secondWord) || isPlaceWordAbbreviation(secondWord, firstWord)
}

// Two names that are not the same place but are probably meant to be, when they are the same words once punctuation and spaces are ignored, when every word of the shorter one matches the start of the longer one, such as Adelaide and Adelaide, SA, where a word may also be an abbreviation of the other, such as Salisbury Nth and Salisbury North, names of one word of fewer than 2 letters are never compared
function arePlaceNamesSimilar(firstName, secondName) {
	let firstWords = getPlaceWords(firstName)
	let secondWords = getPlaceWords(secondName)

	if(firstWords.join(``).length < 2 || secondWords.join(``).length < 2){
		return false
	}

	if(firstWords.join(` `) == secondWords.join(` `)){
		return true
	}

	let [shorterWords, longerWords] = firstWords.length <= secondWords.length ? [firstWords, secondWords] : [secondWords, firstWords]

	return shorterWords.every((word, index) => arePlaceWordsCompatible(word, longerWords[index]))
}

// The number of single letter changes that turn one text into the other, it stops early and answers limit + 1 when the texts differ by more than the limit
function getEditDistance(firstText, secondText, limit) {
	if(Math.abs(firstText.length - secondText.length) > limit){
		return limit + 1
	}

	let previousRow = Array.from({ length : secondText.length + 1 }, (unused, index) => index)

	for(let firstIndex = 1; firstIndex <= firstText.length; firstIndex++){
		let currentRow = [firstIndex]

		for(let secondIndex = 1; secondIndex <= secondText.length; secondIndex++){
			currentRow.push(Math.min(
				previousRow[secondIndex] + 1,
				currentRow[secondIndex - 1] + 1,
				previousRow[secondIndex - 1] + (firstText[firstIndex - 1] == secondText[secondIndex - 1] ? 0 : 1)
			))
		}

		previousRow = currentRow
	}

	return previousRow[secondText.length]
}

// Two parts of a name, one part between commas, that are probably meant to be one place, the same words, a spelling that is one or two letters off (Denmark and Danmark), words that are abbreviations of each other, and for parts of the same broader place also two names that start with the same word (Klemensker Kirke and Klemensker Church), which can also be two different places, so they are only ever suggested
function arePlaceSegmentsSimilar(firstSegment, secondSegment, areSiblings) {
	let firstWords = getPlaceWords(firstSegment)
	let secondWords = getPlaceWords(secondSegment)
	let firstText = firstWords.join(` `)
	let secondText = secondWords.join(` `)
	let shorterLength = Math.min(firstText.length, secondText.length)

	if(firstText == secondText){
		return true
	}

	if(shorterLength >= 5 && getEditDistance(firstText, secondText, shorterLength >= 9 ? 2 : 1) <= (shorterLength >= 9 ? 2 : 1)){
		return true
	}

	if(firstWords.length == secondWords.length && firstWords.every((word, index) => arePlaceWordsCompatible(word, secondWords[index]))){
		return true
	}

	return areSiblings && firstWords.length > 1 && secondWords.length > 1 && firstWords[0].length >= 4 && firstWords[0] == secondWords[0]
}

// Adds to the map of similar places what the hierarchy shows, the pairs of places in the tree that are written differently on the same level or on the same path from the top (Bornholm, Denmark and Bornholm, Danmark, or Klemensker Kirke, Bornholm, Denmark and Klemensker Church, Bornholm, Denmark), and the places that stand alone but are also the first part of a fuller name elsewhere (Bornholm and Bornholm, Denmark), a broader place that nobody has exactly is told to the places that someone has directly below it, so the audit can show it where a person can change it
function addHierarchySimilarPlaces(similarPlaces) {
	let tree = buildPlaceTree()
	let pairs = []
	let getChildNodes = (node) => [...node.childKeys].map((childKey) => tree.get(childKey))
	let getLeadLetter = (node) => normalizeNameText(node.segments[0])[0]

	// Two lists of places are compared, then the places below every pair that looked alike are compared, so only places on matching paths are ever compared with each other
	let compareGroups = (firstNodes, secondNodes) => {
		let isSameGroup = firstNodes === secondNodes

		for(let [firstIndex, firstNode] of firstNodes.entries()){
			for(let secondNode of isSameGroup ? firstNodes.slice(firstIndex + 1) : secondNodes){
				if(firstNode.key == secondNode.key || getLeadLetter(firstNode) != getLeadLetter(secondNode) || !arePlaceSegmentsSimilar(firstNode.segments[0], secondNode.segments[0], isSameGroup)){
					continue
				}

				pairs.push([firstNode, secondNode])

				compareGroups(getChildNodes(firstNode), getChildNodes(secondNode))
			}
		}
	}
	let rootNodes = [...tree.values()].filter((node) => node.parentKey === null)

	compareGroups(rootNodes, rootNodes)

	for(let node of tree.values()){
		if(node.childKeys.size > 1){
			let childNodes = getChildNodes(node)

			compareGroups(childNodes, childNodes)
		}
	}

	let getAnchorNodes = (node) => {
		let anchorNodes = []
		let pendingNodes = [node]

		while(pendingNodes.length > 0 && anchorNodes.length < 3){
			let currentNode = pendingNodes.shift()

			if(!currentNode.isImplicit){
				anchorNodes.push(currentNode)

				continue
			}

			pendingNodes.push(...getChildNodes(currentNode))
		}

		return anchorNodes.slice(0, 3)
	}
	let addSimilarEntry = (anchorNode, otherNode) => {
		if(!similarPlaces.has(anchorNode.key)){
			similarPlaces.set(anchorNode.key, [])
		}

		let entries = similarPlaces.get(anchorNode.key)

		if(!entries.some((entry) => getPlaceKey(entry.name) == otherNode.key)){
			entries.push({
				name : otherNode.name,
				personCount : otherNode.totalPersonIds.size
			})
		}
	}

	for(let [firstNode, secondNode] of pairs){
		for(let anchorNode of getAnchorNodes(firstNode)){
			addSimilarEntry(anchorNode, secondNode)
		}

		for(let anchorNode of getAnchorNodes(secondNode)){
			addSimilarEntry(anchorNode, firstNode)
		}
	}

	let fullerNodesByLeadKey = new Map()

	for(let node of tree.values()){
		if(node.segments.length > 1){
			let leadKey = getPlaceKey(node.segments[0])

			fullerNodesByLeadKey.set(leadKey, [...(fullerNodesByLeadKey.get(leadKey) ?? []), node])
		}
	}

	for(let node of tree.values()){
		if(node.isImplicit || node.segments.length != 1){
			continue
		}

		for(let fullerNode of fullerNodesByLeadKey.get(node.key) ?? []){
			addSimilarEntry(node, fullerNode)
		}
	}
}

// For every place that has a similar one, the other places that it is similar to, the answer is a map from the normalised name of a place to a list of { name, personCount }, a place that nothing is similar to is not in it, the same place written with another case is one place, so it is never similar to itself
function getSimilarPlaces() {
	let places = [...getPlaceIndex().values()]
	let similarPlaces = new Map()

	for(let [index, place] of places.entries()){
		for(let otherPlace of places.slice(index + 1)){
			if(!arePlaceNamesSimilar(place.name, otherPlace.name)){
				continue
			}

			for(let [firstPlace, secondPlace] of [[place, otherPlace], [otherPlace, place]]){
				if(!similarPlaces.has(firstPlace.key)){
					similarPlaces.set(firstPlace.key, [])
				}

				similarPlaces.get(firstPlace.key).push({
					name : secondPlace.name,
					personCount : secondPlace.personIds.size
				})
			}
		}
	}

	addHierarchySimilarPlaces(similarPlaces)

	return similarPlaces
}

// The places whose names match every word of the search, case and accents do not matter, each place once with the number of people who have it, only the names of places are looked at, never the people, so a person is never found by where they were
function findPlaceMatches(terms) {
	let normalizedTerms = terms.map(normalizeNameText).filter((term) => term != ``)

	if(normalizedTerms.length == 0){
		return []
	}

	// Any part of the hierarchy can match, and a place whose broader place matches as well is left out, the broader place stands for it, so Bornholm finds Bornholm, Denmark once and not every place below it, two broader places with the same name under different parents, Bornholm, Denmark and Bornholm, Danmark, are two results
	let tree = buildPlaceTree()
	let isMatch = (node) => normalizedTerms.every((term) => node.key.includes(term))

	return [...tree.values()]
		.filter((node) => isMatch(node) && !(node.parentKey !== null && isMatch(tree.get(node.parentKey))))
		.map((node) => ({
			name : node.name,
			key : node.key,
			personCount : node.totalPersonIds.size,
			directPersonCount : node.personIds.size,
			subPlaceCount : node.subPlaceCount
		}))
		.sort((firstMatch, secondMatch) => firstMatch.name.localeCompare(secondMatch.name))
}

// One place in the search results, the same shape as a person, with a fine text that says it is a place, how many places are below it and how many people are connected to it, every part is separated by a spaced middle dot, and the row has a gap so the name never touches the fine text
function buildPlaceSearchResultHtml(match, index, terms) {
	let detailParts = [
		`Place`,
		match.subPlaceCount > 0 ? describeCount(match.subPlaceCount, `sub-location`, `sub-locations`) : ``,
		describeCount(match.personCount, `person`, `people`)
	]

	return `<div class="result" style="column-gap: .6em" onclick="openPlaceSearchResult(${index})"><div class="text">${buildHighlightHtml(match.name, terms)}</div><div class="kind">${detailParts.filter((detailPart) => detailPart != ``).join(` \u00b7 `)}</div></div>`
}

// The search box is cleared first, which draws the results again, so the place is read before that
function openPlaceSearchResult(index) {
	let match = placeSearchMatches[index]

	if(!match){
		return
	}

	closeSearch()
	openPlaceConnectionsDialog(match.name)
}

// The map of the places, a dialog with a Leaflet map on the Esri World Light Gray basemap, a layer of grey tiles with a layer of place and country labels over it, neither needs a key or a referrer, so both work when the page is opened from a file, this part needs Leaflet, which index.html reads from a CDN before this file, and when Leaflet could not be read the dialog says so and nothing else is affected, the positions of the places are kept in placeCoordinates, which is defined with the places above, and are found again by the key of the place, a position comes from the free OpenStreetMap Nominatim search, one request each 1.1 seconds, trying the broader places of a name when the name itself is not found, or from a pin that was placed by hand, and every position is kept in the browser and in the export file, so a place that has a position never asks the network again, only the names of places are ever sent, never a person

placeCoordinates = loadPlaceCoordinates()

let nominatimEndpoint = `https://nominatim.openstreetmap.org/search`
let nominatimIntervalMilliseconds = 1100
let mapTileUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`
let mapLabelTileUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`

// In the dark theme the map is the Esri World Dark Gray basemap, the same two layers, tiles and then labels, and no more a key or a referrer than the light one
let mapDarkTileUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`
let mapDarkLabelTileUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`

// The Esri tiles stop at zoom 16, so the map does too
let mapMaximumZoom = 16
let mapAttribution = `Tiles &copy; Esri`

// The most that a popup lists before it says how many more there are
let mapPopupEventLimit = 40

// How long the last message of the geocoder stays when it is done, and how long after the last result the pins are drawn again, so a quick run of results is drawn once
let mapProgressHideMilliseconds = 7000
let mapRenderDelayMilliseconds = 400

// What the map shows, mode is all for every place and journey for the places of the person on screen, familyKey is the family name that the places are limited to, and an empty text is every family, pinPlacementName is the place that the next click on the map puts a pin on, focusPlaceName is the place that the map was opened on, autoFit is true until the person moves the map, so pins that come in later are still brought into view
let mapState = {
	mode : `all`,
	familyKey : ``,
	labelLayer : null,
	leafletMap : null,
	markerLayer : null,
	pinPlacementName : null,
	focusPlaceName : null,
	autoFit : true,
	renderTimer : null,
	boundsPoints : [],
	focusPoints : [],
	legendSteps : [],
	tileLayer : null
}

// What the geocoder is doing, the keys of the names that were not found are kept for this visit, so one that is not on the map is not asked for again and again
let geocodingState = {
	isRunning : false,
	shouldStop : false,
	failedKeys : new Set(),
	lastRequestAt : 0,
	hideTimer : null
}

function isLeafletReady() {
	return typeof L != `undefined` && typeof L.map == `function`
}

// The positions go into the export file next to the people, an older file has none
let originalBuildExportDataForMap = buildExportData

buildExportData = () => ({
	...originalBuildExportDataForMap(),
	placeCoordinates : placeCoordinates
})

// An import brings its positions in, and a file with none changes nothing, positions are only a memory of where places are, so the ones that were here stay, and for a place that both have the better one stays, a pin by hand over a looked up one, and the one in the file when they are as good, the names of the places of the file are written the way the page writes them, which is done when the people are imported, so the keys are made the same way
let originalApplyImportForMap = applyImport

applyImport = (data) => {
	let importedCoordinates = sanitizePlaceCoordinates(data.placeCoordinates)

	for(let [placeKey, entry] of Object.entries(importedCoordinates)){
		if(!placeCoordinates[placeKey] || getPlaceCoordinateRank(entry) >= getPlaceCoordinateRank(placeCoordinates[placeKey])){
			placeCoordinates[placeKey] = entry
		}
	}

	savePlaceCoordinates()

	originalApplyImportForMap(data)
}

// The family names to choose from, each once, written as the first person who has it wrote it, with the number of people, a person is counted for the name they have now and for their birth name, as the directory lists them
function getMapFamilyOptions() {
	let optionByKey = new Map()

	for(let person of Object.values(persons)){
		let name = getPreferredName(person)

		for(let nameText of [name.lastName ?? ``, hasDistinctBirthName(name) ? name.birthName : ``]){
			let nameKey = normalizeNameText(nameText)

			if(nameKey == ``){
				continue
			}

			if(!optionByKey.has(nameKey)){
				optionByKey.set(nameKey, {
					key : nameKey,
					label : nameText.trim(),
					personCount : 0
				})
			}

			optionByKey.get(nameKey).personCount += 1
		}
	}

	return [...optionByKey.values()].sort((firstOption, secondOption) => firstOption.label.localeCompare(secondOption.label))
}

// Everybody with a family name, by last name and by birth name
function getMapFamilyMemberIds(familyKey) {
	let memberIds = new Set()

	for(let [personId, person] of Object.entries(persons)){
		let name = getPreferredName(person)

		if(normalizeNameText(name.lastName ?? ``) == familyKey || (hasDistinctBirthName(name) && normalizeNameText(name.birthName) == familyKey)){
			memberIds.add(Number(personId))
		}
	}

	return memberIds
}

function renderMapFamilyFilter() {
	let selectElement = document.getElementById(`mapFamilyFilter`)
	let options = getMapFamilyOptions()

	if(mapState.familyKey != `` && !options.some((option) => option.key == mapState.familyKey)){
		mapState.familyKey = ``
	}

	selectElement.innerHTML = `<option value="">All family names</option>${options.map((option) => `<option value="${escapeHtml(option.key)}"${option.key == mapState.familyKey ? ` selected` : ``}>${escapeHtml(option.label)} (${option.personCount})</option>`).join(``)}`
	selectElement.disabled = mapState.mode != `all`
}

function renderMapModes() {
	for(let modeElement of document.querySelectorAll(`#mapModes > .choice`)){
		modeElement.classList.toggle(`selected`, modeElement.dataset.mode == mapState.mode)
	}

	document.getElementById(`mapFamilyFilter`).disabled = mapState.mode != `all`
}

function setMapMode(modeValue) {
	mapState.mode = modeValue
	mapState.autoFit = true

	renderMapModes()
	renderMap()
	startGeocoding(false)
}

function setMapFamilyFilter(familyKey) {
	mapState.familyKey = familyKey
	mapState.autoFit = true

	renderMap()
}

// The map is made once, the first time the dialog opens, and the pins are drawn on a layer that is emptied each time, a map that was in a dialog that was hidden has no size, so it is measured again whenever its box changes, and the first time it has a size the view is fitted, a hand on the map or a turn of the wheel means the person is looking where they want, and then the view is left alone
function ensureLeafletMap() {
	if(mapState.leafletMap){
		return true
	}

	if(!isLeafletReady()){
		return false
	}

	let canvasElement = document.getElementById(`mapCanvas`)
	let leafletMap = L.map(canvasElement, {
		maxZoom : mapMaximumZoom,
		minZoom : 2,
		worldCopyJump : true
	}).setView([20, 0], 2)

	mapState.tileLayer = L.tileLayer(getActiveTheme() == `dark` ? mapDarkTileUrl : mapTileUrl, {
		attribution : mapAttribution,
		maxZoom : mapMaximumZoom
	}).addTo(leafletMap)

	mapState.labelLayer = L.tileLayer(getActiveTheme() == `dark` ? mapDarkLabelTileUrl : mapLabelTileUrl, {
		maxZoom : mapMaximumZoom
	}).addTo(leafletMap)

	mapState.leafletMap = leafletMap
	mapState.markerLayer = L.layerGroup().addTo(leafletMap)

	leafletMap.on(`click`, handleMapClick)

	for(let eventName of [`pointerdown`, `wheel`]){
		canvasElement.addEventListener(eventName, () => {
			mapState.autoFit = false
		}, { passive : true })
	}

	new ResizeObserver(() => {
		if(canvasElement.clientWidth == 0 || !document.getElementById(`mapDialog`).open){
			return
		}

		leafletMap.invalidateSize()

		if(mapState.autoFit){
			fitMapView()
		}
	}).observe(canvasElement)

	return true
}

// The two tile layers change to the tiles of the theme that is on, the view, the pins and the zoom stay as they are, a map that was never opened has no layers and reads the theme when it is made
function updateMapTheme() {
	if(!mapState.tileLayer || !mapState.labelLayer){
		return
	}

	let isDark = getActiveTheme() == `dark`

	mapState.tileLayer.setUrl(isDark ? mapDarkTileUrl : mapTileUrl)
	mapState.labelLayer.setUrl(isDark ? mapDarkLabelTileUrl : mapLabelTileUrl)
}

// Brings the places into view, the places that the map was opened on if there are pins for them, else everything that is drawn, one pin is shown close and several are fitted with room around them, nothing at all shows the world
function fitMapView() {
	let leafletMap = mapState.leafletMap

	if(!leafletMap || document.getElementById(`mapCanvas`).clientWidth == 0){
		return
	}

	let points = mapState.focusPoints.length > 0 ? mapState.focusPoints : mapState.boundsPoints

	if(points.length == 0){
		leafletMap.setView([20, 0], 2, { animate : false })
	} else if(points.length == 1){
		leafletMap.setView(points[0], mapState.focusPoints.length > 0 ? 14 : 10, { animate : false })
	} else {
		leafletMap.fitBounds(L.latLngBounds(points), {
			animate : false,
			maxZoom : 14,
			padding : [40, 40]
		})
	}
}

// The points of the places that the map was opened on, the place and every place below it that has a position, and when none has one the nearest broader place that does, so a place with no pin yet is still shown in the right region
function getMapFocusPoints() {
	if(!mapState.focusPlaceName){
		return []
	}

	let tree = buildPlaceTree()
	let focusKey = getPlaceKey(mapState.focusPlaceName)
	let points = getPlaceSubtreeKeys(tree, focusKey)
		.map((placeKey) => placeCoordinates[placeKey])
		.filter((entry) => entry)
		.map((entry) => [entry.lat, entry.lng])

	if(points.length > 0){
		return points
	}

	for(let ancestorName of getPlaceAncestorNames(mapState.focusPlaceName)){
		let entry = getPlaceCoordinate(ancestorName)

		if(entry){
			return [[entry.lat, entry.lng]]
		}
	}

	return []
}

// What a pin says when it is clicked, every place at that spot with its events in time order, and what can be done with the place, the text is escaped and the places are found again by their names, which are in attributes, so nothing typed can run
function buildMapPopupHtml(group) {
	return group.places.map((place) => {
		let connections = buildPlaceConnectionsFromEvents(place.events)
		let shownConnections = connections.slice(0, mapPopupEventLimit)
		let rowsHtml = shownConnections.map((connection) => {
			let rolesText = connection.places
				.map((connectionPlace) => {
					let yearsText = getPlaceYearsText(connectionPlace, `\u2013`)

					return `${connectionPlace.title ?? placeKindLabels[connectionPlace.kind] ?? placeKindLabels.other}${yearsText == `` ? `` : ` ${yearsText}`}`
				})
				.join(`, `)

			return `<div class="mapPopupRow"><span class="who" data-person-id="${connection.personId}" onclick="openMapPerson(this)">${escapeHtml(getNameLabel(connection.person))}${buildPersonCueHtml(connection.person)}</span><span class="what">${escapeHtml(rolesText)}</span></div>`
		}).join(``)
		let moreText = connections.length > shownConnections.length ? `<div class="mapPopupMore">and ${connections.length - shownConnections.length} more</div>` : ``
		let approximateText = place.isApproximate ? `<div class="mapPopupNote">Placed on a broader place, not exact</div>` : ``

		return `<div class="mapPopupPlace"><div class="mapPopupTitle">${escapeHtml(place.name)}</div>${approximateText}<div class="mapPopupRows">${rowsHtml}${moreText}</div><div class="mapPopupActions"><span data-place-name="${escapeHtml(place.name)}" onclick="openMapPlace(this)">Open place</span><span data-place-name="${escapeHtml(place.name)}" onclick="startMapPinPlacement(this)">Set / Move pin</span></div></div>`
	}).join(``)
}

// The pins of every place that has a position, a pin shows how many people are connected to the places at its spot, bigger for more, places at the same spot are one pin, which is also what happens to a place that was put on a broader place, the places can be limited to a family name, and then the lines from each person to their children of the same family show how the name moved from one generation to the next
function renderMapAllPlaces() {
	let eventMap = buildPlaceEventMap()
	let tree = buildPlaceTree()
	let familyMemberIds = mapState.familyKey == `` ? null : getMapFamilyMemberIds(mapState.familyKey)
	let groupByCoordinate = new Map()
	let unmappedCount = 0
	let personIdsWithPlaces = new Set()

	for(let [placeKey, allEvents] of eventMap){
		let events = familyMemberIds ? allEvents.filter((event) => familyMemberIds.has(event.personId)) : allEvents

		if(events.length == 0){
			continue
		}

		let entry = placeCoordinates[placeKey]

		if(!entry){
			unmappedCount += 1

			continue
		}

		let coordinateKey = `${entry.lat.toFixed(5)},${entry.lng.toFixed(5)}`

		if(!groupByCoordinate.has(coordinateKey)){
			groupByCoordinate.set(coordinateKey, {
				lat : entry.lat,
				lng : entry.lng,
				places : [],
				personIds : new Set(),
				isApproximate : false
			})
		}

		let group = groupByCoordinate.get(coordinateKey)

		group.places.push({
			key : placeKey,
			name : tree.get(placeKey)?.name ?? events[0].place.name,
			events : events,
			isApproximate : entry.approximate === true
		})

		group.isApproximate = group.isApproximate || entry.approximate === true

		for(let event of events){
			group.personIds.add(event.personId)
			personIdsWithPlaces.add(event.personId)
		}
	}

	mapState.boundsPoints = []

	for(let group of groupByCoordinate.values()){
		let count = group.personIds.size
		let size = Math.round(Math.min(48, 22 + Math.sqrt(count) * 5))
		let marker = L.marker([group.lat, group.lng], {
			icon : L.divIcon({
				className : `mapPinIcon`,
				html : `<div class="mapPin${group.isApproximate ? ` approximate` : ``}" style="width: ${size}px; height: ${size}px">${count}</div>`,
				iconSize : [size, size],
				iconAnchor : [size / 2, size / 2]
			}),
			title : group.places.map((place) => place.name).join(` \u00b7 `)
		})

		group.places.sort((firstPlace, secondPlace) => firstPlace.name.localeCompare(secondPlace.name))

		marker.bindPopup(buildMapPopupHtml(group), {
			className : `mapPopup`,
			maxWidth : 340,
			minWidth : 230
		})
		marker.addTo(mapState.markerLayer)

		mapState.boundsPoints.push([group.lat, group.lng])
	}

	if(familyMemberIds){
		drawMapFamilyLines(familyMemberIds)
	}

	mapState.legendSteps = []

	return {
		pinCount : groupByCoordinate.size,
		unmappedCount : unmappedCount
	}
}

// The first place of a person that has a position, in the order of a life, so the line of a family starts where each person started
function getMapPersonAnchor(personId) {
	let places = getPlaceEntries(persons[personId])
		.map((place, storedIndex) => ({
			place : place,
			storedIndex : storedIndex
		}))
		.sort(comparePlacesByLifeStage)

	for(let entry of places){
		let coordinate = getPlaceCoordinate(entry.place.name)

		if(coordinate){
			return coordinate
		}
	}

	return null
}

// A thin line from a parent to a child when both have the family name and both have a position, in different spots, the line is only drawn when a family name is chosen
function drawMapFamilyLines(familyMemberIds) {
	let drawnKeys = new Set()

	for(let personId of familyMemberIds){
		for(let entry of persons[personId]?.relations?.children ?? []){
			let childId = entry.personId == null ? null : Number(entry.personId)

			if(childId == null || !familyMemberIds.has(childId) || drawnKeys.has(`${personId}>${childId}`)){
				continue
			}

			drawnKeys.add(`${personId}>${childId}`)

			let parentAnchor = getMapPersonAnchor(personId)
			let childAnchor = getMapPersonAnchor(childId)

			if(!parentAnchor || !childAnchor || (parentAnchor.lat == childAnchor.lat && parentAnchor.lng == childAnchor.lng)){
				continue
			}

			L.polyline([[parentAnchor.lat, parentAnchor.lng], [childAnchor.lat, childAnchor.lng]], {
				color : `#4a76a8`,
				interactive : false,
				opacity : .45,
				weight : 1.5
			}).addTo(mapState.markerLayer)
		}
	}
}

// The journey of the person on screen, the places in the order of a life, born, then lived by the year it started, then died, then buried, then the others, every place is a numbered pin, a spot that is visited more than once shows every number, and a dashed line joins the spots in that order, the places with no position yet are in the list but not on the map
function renderMapJourney() {
	let personId = activeHistory.at(-1)
	let person = persons[personId]

	mapState.boundsPoints = []
	mapState.legendSteps = []

	if(!person || (getPlaceEntries(person)).length == 0){
		return {
			pinCount : 0,
			unmappedCount : 0,
			emptyText : person ? `${getNameLabel(person)} has no places yet.` : `Open a person first to see their journey.`
		}
	}

	let steps = (getPlaceEntries(person))
		.map((place, storedIndex) => ({
			place : place,
			storedIndex : storedIndex
		}))
		.sort(comparePlacesByLifeStage)
		.map((step, index) => ({
			...step,
			number : index + 1,
			coordinate : getPlaceCoordinate(step.place.name)
		}))
	let groupByCoordinate = new Map()
	let pathPoints = []

	for(let step of steps){
		if(!step.coordinate){
			continue
		}

		let coordinateKey = `${step.coordinate.lat.toFixed(5)},${step.coordinate.lng.toFixed(5)}`

		if(!groupByCoordinate.has(coordinateKey)){
			groupByCoordinate.set(coordinateKey, {
				lat : step.coordinate.lat,
				lng : step.coordinate.lng,
				steps : []
			})
		}

		groupByCoordinate.get(coordinateKey).steps.push(step)

		if(pathPoints.length == 0 || pathPoints.at(-1)[0] != step.coordinate.lat || pathPoints.at(-1)[1] != step.coordinate.lng){
			pathPoints.push([step.coordinate.lat, step.coordinate.lng])
		}
	}

	if(pathPoints.length > 1){
		L.polyline(pathPoints, {
			color : `#4a76a8`,
			dashArray : `7 9`,
			interactive : false,
			opacity : .85,
			weight : 2.5
		}).addTo(mapState.markerLayer)
	}

	for(let group of groupByCoordinate.values()){
		let labelText = group.steps.map((step) => step.number).join(`, `)
		let width = Math.max(26, 12 + labelText.length * 8)
		let popupHtml = group.steps
			.map((step) => {
				let yearsText = getPlaceYearsText(step.place, `\u2013`)

				return `<div class="mapPopupRow"><span class="what">${step.number}</span><span class="who plain">${escapeHtml(step.place.title ?? placeKindLabels[step.place.kind] ?? placeKindLabels.other)} \u00b7 ${escapeHtml(step.place.name)}${yearsText == `` ? `` : ` \u00b7 ${escapeHtml(yearsText)}`}</span></div>`
			})
			.join(``)
		let marker = L.marker([group.lat, group.lng], {
			icon : L.divIcon({
				className : `mapPinIcon`,
				html : `<div class="mapStep" style="width: ${width}px">${escapeHtml(labelText)}</div>`,
				iconSize : [width, 26],
				iconAnchor : [width / 2, 13]
			})
		})

		marker.bindPopup(`<div class="mapPopupPlace"><div class="mapPopupRows">${popupHtml}</div></div>`, {
			className : `mapPopup`,
			maxWidth : 340
		})
		marker.addTo(mapState.markerLayer)

		mapState.boundsPoints.push([group.lat, group.lng])
	}

	mapState.legendSteps = steps

	return {
		pinCount : groupByCoordinate.size,
		unmappedCount : steps.filter((step) => !step.coordinate).length
	}
}

// The list over the corner of the map in journey mode, one line for each place in order, clicking a line that has a position moves the map there, the lines of places with no position are muted
function renderMapLegend() {
	let legendElement = document.getElementById(`mapLegend`)

	if(mapState.mode != `journey` || mapState.legendSteps.length == 0){
		legendElement.hidden = true
		legendElement.innerHTML = ``

		return
	}

	legendElement.hidden = false
	legendElement.innerHTML = mapState.legendSteps
		.map((step) => {
			let yearsText = getPlaceYearsText(step.place, `\u2013`)

			return `<div class="legendRow${step.coordinate ? `` : ` unmapped`}"${step.coordinate ? ` data-lat="${step.coordinate.lat}" data-lng="${step.coordinate.lng}" onclick="flyToMapLegendStep(this)"` : ``}><span class="number">${step.number}</span><span class="text">${escapeHtml(step.place.title ?? placeKindLabels[step.place.kind] ?? placeKindLabels.other)} \u00b7 ${escapeHtml(step.place.name)}${yearsText == `` ? `` : ` \u00b7 ${escapeHtml(yearsText)}`}</span></div>`
		})
		.join(``)
}

function flyToMapLegendStep(element) {
	mapState.autoFit = false

	mapState.leafletMap?.flyTo([Number(element.dataset.lat), Number(element.dataset.lng)], Math.max(mapState.leafletMap.getZoom(), 11))
}

// What the line under the toolbar of the map says, how to place a pin when that is going on, else how many places have no position and what is being done about it
function renderMapNotice(result) {
	let noticeElement = document.getElementById(`mapNotice`)

	if(mapState.pinPlacementName){
		noticeElement.hidden = false
		noticeElement.innerHTML = `<span>Click the map to put \u201c${escapeHtml(mapState.pinPlacementName)}\u201d there</span><span class="action" onclick="cancelMapPinPlacement()">Cancel</span>`

		return
	}

	let messageText = result.emptyText ?? (result.pinCount == 0 && result.unmappedCount == 0 ? (mapState.familyKey == `` ? `There are no places yet.` : `Nobody with this family name has a place.`) : ``)

	if(messageText == `` && result.unmappedCount > 0){
		messageText = `${describeCount(result.unmappedCount, `place has`, `places have`)} no position yet${geocodingState.isRunning ? `, they are being looked up` : ``}`
	}

	noticeElement.hidden = messageText == ``
	noticeElement.textContent = messageText
}

// Draws the map again from the data, the pins of the mode that is chosen, the legend and the notice, the view is only moved when the person has not moved it themselves
function renderMap() {
	if(!ensureLeafletMap()){
		return
	}

	mapState.markerLayer.clearLayers()

	let result = mapState.mode == `journey` ? renderMapJourney() : renderMapAllPlaces()

	mapState.focusPoints = mapState.mode == `all` ? getMapFocusPoints() : []

	renderMapLegend()
	renderMapNotice(result)

	document.getElementById(`mapCanvas`).classList.toggle(`placingPin`, mapState.pinPlacementName != null)

	if(mapState.autoFit){
		fitMapView()
	}
}

// A burst of results from the geocoder is drawn once, a little after the last one
function scheduleMapRender() {
	if(mapState.renderTimer !== null){
		return
	}

	mapState.renderTimer = setTimeout(() => {
		mapState.renderTimer = null

		if(document.getElementById(`mapDialog`).open){
			renderMap()
		}
	}, mapRenderDelayMilliseconds)
}

// Opens the map, options.mode is all or journey, options.placeName is a place to zoom to with the places below it, and options.pinPlacement says that the next click is to put a pin on that place, the dialog of the place that it came from is closed, and the geocoder starts for the places that have no position, the ones that matter to what is on screen first
function openMapDialog(options = {}) {
	let placeConnectionsDialog = document.getElementById(`placeConnectionsDialog`)
	let dialogElement = document.getElementById(`mapDialog`)

	if(placeConnectionsDialog.open){
		placeConnectionsDialog.close()
	}

	mapState.mode = options.mode ?? `all`
	mapState.focusPlaceName = options.placeName ?? null
	mapState.pinPlacementName = options.pinPlacement ? options.placeName : null
	mapState.autoFit = true

	if(!dialogElement.open){
		dialogElement.showModal()
	}

	renderMapModes()
	renderMapFamilyFilter()

	if(!ensureLeafletMap()){
		document.getElementById(`mapNotice`).hidden = false
		document.getElementById(`mapNotice`).textContent = `The map could not be loaded. It needs a connection to unpkg.com for the map library.`

		return
	}

	renderMap()

	// The dialog is still fading in, so the map is measured again once it has its size
	setTimeout(() => {
		mapState.leafletMap.invalidateSize()

		if(mapState.autoFit){
			fitMapView()
		}
	}, 300)

	startGeocoding(false)
}

function closeMapDialog() {
	document.getElementById(`mapDialog`).close()
}

// Whatever closes the dialog, the button or Escape, stops the geocoder and a pin that was being placed
document.getElementById(`mapDialog`).addEventListener(`close`, () => {
	geocodingState.shouldStop = true
	mapState.pinPlacementName = null

	clearTimeout(mapState.renderTimer)

	mapState.renderTimer = null
	mapState.leafletMap?.closePopup()
})

// The buttons of the place dialog, a pin is set on the place on show, and the map zooms to it and to the places below it
function viewPlaceOnMap() {
	openMapDialog({ placeName : placeConnectionsState.name })
}

function pinPlaceOnMap() {
	if(!isEditMode){
		return
	}

	openMapDialog({
		placeName : placeConnectionsState.name,
		pinPlacement : true
	})
}

// The buttons of a popup, a person opens their page and a place opens its dialog, both close the map
function openMapPerson(element) {
	closeMapDialog()
	viewPerson(Number(element.dataset.personId))
}

function openMapPlace(element) {
	let placeName = element.dataset.placeName

	closeMapDialog()
	openPlaceConnectionsDialog(placeName)
}

function startMapPinPlacement(element) {
	mapState.leafletMap?.closePopup()

	mapState.pinPlacementName = element.dataset.placeName
	mapState.autoFit = false

	renderMap()
}

function cancelMapPinPlacement() {
	mapState.pinPlacementName = null

	renderMap()
}

// A click on the map while a pin is being placed saves the position at once and for good, as a pin by hand, which no looked up position replaces, the longitude is brought back to the range of the world when the map was moved around it
function handleMapClick(event) {
	if(!mapState.pinPlacementName){
		return
	}

	let placeName = mapState.pinPlacementName
	let position = event.latlng.wrap()

	setPlaceCoordinate(placeName, {
		lat : position.lat,
		lng : position.lng,
		source : `manual`,
		hierarchy : getPlaceAncestorNames(placeName)
	})

	mapState.pinPlacementName = null
	mapState.focusPlaceName = placeName

	renderMap()
	showMapProgress(`Pin saved for ${placeName}`, true)
}

// The small status of the geocoder in the toolbar of the map, while it works it stays and has a Stop, when it is done it goes away by itself
function showMapProgress(text, shouldHide) {
	let progressElement = document.getElementById(`mapProgress`)

	clearTimeout(geocodingState.hideTimer)

	progressElement.hidden = text == ``
	progressElement.innerHTML = `<span class="text">${escapeHtml(text)}</span>${geocodingState.isRunning ? `<span class="stop" onclick="stopGeocoding()">Stop</span>` : ``}`

	if(shouldHide && text != ``){
		geocodingState.hideTimer = setTimeout(() => {
			progressElement.hidden = true
		}, mapProgressHideMilliseconds)
	}
}

function stopGeocoding() {
	geocodingState.shouldStop = true
}

// One search of Nominatim, at least 1.1 seconds after the one before, the answer is the first hit or nothing, a refusal or a network error is an error, so the run stops instead of asking again and again
async function queryNominatim(searchText) {
	let waitMilliseconds = geocodingState.lastRequestAt + nominatimIntervalMilliseconds - Date.now()

	if(waitMilliseconds > 0){
		await new Promise((resolve) => setTimeout(resolve, waitMilliseconds))
	}

	geocodingState.lastRequestAt = Date.now()

	let response = await fetch(`${nominatimEndpoint}?${new URLSearchParams({
		format : `jsonv2`,
		limit : `1`,
		q : searchText,
		[`accept-language`] : `en`
	})}`)

	if(!response.ok){
		throw new Error(`HTTP ${response.status}`)
	}

	let results = await response.json()
	let firstResult = Array.isArray(results) ? results[0] : null
	let latitude = firstResult ? Number(firstResult.lat) : NaN
	let longitude = firstResult ? Number(firstResult.lon) : NaN

	return Number.isFinite(latitude) && Number.isFinite(longitude) ? {
		lat : latitude,
		lng : longitude,
		displayName : typeof firstResult.display_name == `string` ? firstResult.display_name : ``
	} : null
}

// Looks for a place and then for each broader place of its name in turn, Hackham Cemetery, Hackham, South Australia, then Hackham, South Australia, then South Australia, a broader place that already has a position is used without asking, one that is found is kept as well, because the next place of that area needs it, a position that was found for a broader place is marked approximate with the name it comes from, the answer is the entry for the place, or nothing when no name of the hierarchy is found
async function geocodePlaceName(name) {
	let segments = getPlaceSegments(name)

	for(let startIndex = 0; startIndex < segments.length; startIndex++){
		if(geocodingState.shouldStop){
			return null
		}

		let candidateName = segments.slice(startIndex).join(`, `)
		let candidateKey = getPlaceKey(candidateName)
		let cachedEntry = startIndex == 0 ? null : placeCoordinates[candidateKey]
		let result = cachedEntry ?? (geocodingState.failedKeys.has(candidateKey) ? null : await queryNominatim(candidateName))

		if(!result){
			geocodingState.failedKeys.add(candidateKey)

			continue
		}

		if(startIndex > 0 && !cachedEntry){
			setPlaceCoordinate(candidateName, {
				lat : result.lat,
				lng : result.lng,
				source : `geocoded`,
				displayName : result.displayName,
				hierarchy : getPlaceAncestorNames(candidateName)
			})
		}

		return {
			lat : result.lat,
			lng : result.lng,
			source : `geocoded`,
			...(startIndex > 0 ? {
				approximate : true,
				resolvedFrom : candidateName
			} : {}),
			displayName : result.displayName ?? ``,
			hierarchy : getPlaceAncestorNames(name)
		}
	}

	return null
}

// The places that have no position, in the order of what is on screen, the place the map was opened on and the places below it first, in the journey the places of the person, and then the places with the most people, the places that the geocoder already did not find in this visit are left out
function buildGeocodingQueue() {
	let tree = buildPlaceTree()
	let priorityKeys = new Set()

	if(mapState.mode == `journey`){
		for(let place of getPlaceEntries(persons[activeHistory.at(-1)])){
			priorityKeys.add(getPlaceKey(place.name))
		}
	} else if(mapState.focusPlaceName){
		for(let placeKey of getPlaceSubtreeKeys(tree, getPlaceKey(mapState.focusPlaceName))){
			priorityKeys.add(placeKey)
		}
	}

	return [...getPlaceIndex().values()]
		.filter((place) => !placeCoordinates[place.key] && !geocodingState.failedKeys.has(place.key))
		.sort((firstPlace, secondPlace) => Number(priorityKeys.has(secondPlace.key)) - Number(priorityKeys.has(firstPlace.key)) || secondPlace.personIds.size - firstPlace.personIds.size || firstPlace.name.localeCompare(secondPlace.name))
}

// Looks up every place that has no position, one by one, with a status that says where it is and a Stop, a result is saved at once, so closing the map or reloading the page loses nothing, the Locate button of the toolbar asks again for the names that were not found before, opening the map starts it by itself
async function startGeocoding(isManual) {
	if(geocodingState.isRunning){
		return
	}

	if(isManual){
		geocodingState.failedKeys.clear()
	}

	let queue = buildGeocodingQueue()

	if(queue.length == 0){
		if(isManual){
			showMapProgress(`Every place has a position`, true)
		}

		return
	}

	geocodingState.isRunning = true
	geocodingState.shouldStop = false

	let locatedCount = 0
	let missedCount = 0

	try {
		for(let [index, place] of queue.entries()){
			if(geocodingState.shouldStop){
				break
			}

			showMapProgress(`Locating ${index + 1} of ${queue.length} \u00b7 ${place.name}`, false)

			let entry = await geocodePlaceName(place.name)

			if(geocodingState.shouldStop){
				break
			}

			if(entry){
				setPlaceCoordinate(place.name, entry)

				locatedCount += 1

				scheduleMapRender()
			} else {
				missedCount += 1
			}
		}

		geocodingState.isRunning = false

		showMapProgress(`${geocodingState.shouldStop ? `Stopped` : `Done`} \u00b7 ${locatedCount} located${missedCount > 0 ? `, ${missedCount} not found` : ``}`, true)
	} catch(error) {
		geocodingState.isRunning = false

		showMapProgress(`Locating paused \u00b7 ${error.message}`, true)
	}

	geocodingState.isRunning = false

	if(document.getElementById(`mapDialog`).open){
		renderMap()
	}
}