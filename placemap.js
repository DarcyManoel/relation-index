// The map of the places, a dialog with a Leaflet map on the Esri World Light Gray basemap, a layer of grey tiles with a layer of place and country labels over it, neither needs a key or a referrer, so both work when the page is opened from a file, this file is read after constellation.js and before relations.js, it needs Leaflet, which index.html reads from a CDN before this file, and when Leaflet could not be read the dialog says so and nothing else is affected, the positions of the places are kept in placeCoordinates, which places.js defines, and are found again by the key of the place, a position comes from the free OpenStreetMap Nominatim search, one request each 1.1 seconds, trying the broader places of a name when the name itself is not found, or from a pin that was placed by hand, and every position is kept in the browser and in the export file, so a place that has a position never asks the network again, only the names of places are ever sent, never a person

placeCoordinates = loadPlaceCoordinates()

let nominatimEndpoint = `https://nominatim.openstreetmap.org/search`
let nominatimIntervalMilliseconds = 1100
let mapTileUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`
let mapLabelTileUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`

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
	leafletMap : null,
	markerLayer : null,
	pinPlacementName : null,
	focusPlaceName : null,
	autoFit : true,
	renderTimer : null,
	boundsPoints : [],
	focusPoints : [],
	legendSteps : []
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

	L.tileLayer(mapTileUrl, {
		attribution : mapAttribution,
		maxZoom : mapMaximumZoom
	}).addTo(leafletMap)

	L.tileLayer(mapLabelTileUrl, {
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

					return `${placeKindLabels[connectionPlace.kind] ?? placeKindLabels.other}${yearsText == `` ? `` : ` ${yearsText}`}`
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
	let places = (persons[personId]?.places ?? [])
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

	if(!person || (person.places ?? []).length == 0){
		return {
			pinCount : 0,
			unmappedCount : 0,
			emptyText : person ? `${getNameLabel(person)} has no places yet.` : `Open a person first to see their journey.`
		}
	}

	let steps = (person.places ?? [])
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

				return `<div class="mapPopupRow"><span class="what">${step.number}</span><span class="who plain">${escapeHtml(placeKindLabels[step.place.kind] ?? placeKindLabels.other)} \u00b7 ${escapeHtml(step.place.name)}${yearsText == `` ? `` : ` \u00b7 ${escapeHtml(yearsText)}`}</span></div>`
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

			return `<div class="legendRow${step.coordinate ? `` : ` unmapped`}"${step.coordinate ? ` data-lat="${step.coordinate.lat}" data-lng="${step.coordinate.lng}" onclick="flyToMapLegendStep(this)"` : ``}><span class="number">${step.number}</span><span class="text">${escapeHtml(placeKindLabels[step.place.kind] ?? placeKindLabels.other)} \u00b7 ${escapeHtml(step.place.name)}${yearsText == `` ? `` : ` \u00b7 ${escapeHtml(yearsText)}`}</span></div>`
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
		for(let place of persons[activeHistory.at(-1)]?.places ?? []){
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
