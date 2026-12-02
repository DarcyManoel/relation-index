// The family constellation at the top of the directory, which stays in place while only the list under it scrolls, and which shows where the person under the pointer, or under the keyboard, stands in it, every person is a dot, the height of the dot is the year of birth, the people who are connected by parents, siblings, partners or children make one family tree, the trees stand side by side from the biggest to the smallest, and the people who are connected to nobody are grouped at the right end, hovering a tree draws a halo around it and clicking it filters the list of the directory below to the people of that tree, this file is read after contacts.js and before relations.js, it wraps the directory of scripts.js and tags.js, nothing here is saved, the picture is made again from the people every time the directory is drawn

// The same colours as the silhouettes of the profile, a person with no gender is grey
let constellationGenderColors = {
	male : `#4a76a8`,
	female : `#b55674`,
	[`non-binary`] : `#7b56b0`,
	unknown : `#808080`
}

// The measures of the picture in pixels, the height never changes and the width follows the directory, when the trees need more room than that the picture scrolls sideways instead of squeezing them together, so two trees never touch
let constellationHeightPixels = 260
let constellationLeftMarginPixels = 60

// The width of the strip of years at the left, it stays in view when the picture scrolls sideways, the first dot is further from the left edge than the strip is wide, so no dot is ever under it
let constellationAxisWidthPixels = 46
let constellationRightMarginPixels = 16
let constellationTopMarginPixels = 16
let constellationBottomMarginPixels = 16
let constellationBandHeightPixels = 30
let constellationDotRadiusPixels = 4
let constellationHaloPaddingPixels = 10
let constellationNodeSpacingPixels = 14
let constellationTreeGapPixels = 46
let constellationLaneSpacingPixels = 24
let constellationLaneGapPixels = 26
let constellationLayerThresholdPixels = 8
let constellationRelaxationRounds = 24

// How many years a child is born after a parent, used when a birth year has to be worked out from the relatives
let constellationGenerationYears = 28
let constellationFadeMilliseconds = 160

// The weights of the pull between two people when their positions along the line are worked out, partners and siblings are held close, parents and children less
let constellationPullWeights = {
	partner : 4,
	sibling : 3,
	family : 1.5
}

// The root of the tree that the directory is filtered on, it is the smallest id of the people in the tree, so a tree is found again after the people were changed, and the tree is dropped when its people are gone, null shows everybody
let activeConstellationRootId = null

// What is on screen now, the layout that was made the last time the directory was drawn, the tree under the pointer and how far its halo has faded in
let constellationLayout = null
let hoveredConstellationIndex = null
let constellationHoverProgress = 1
let constellationHoverStartMilliseconds = 0
let constellationAnimationFrame = null

// The tallest and the shortest the picture is, in a low window it is shorter so the list keeps room, the height is read when the layout is made
let constellationMaximumHeightPixels = 260
let constellationMinimumHeightPixels = 170
let constellationHeightShare = .3

// The row of the list under the pointer, and what the row stands for on the picture, a person and the family name of the group the row is listed under, with everybody who is listed under that name, null when no row is under the pointer or the keyboard, the row of the keyboard wins over the row of the pointer
let hoveredDirectoryRowElement = null
let directoryHighlight = null

// How far the rings of the highlight stand off the dots
let constellationFamilyCirclePaddingPixels = 9

// The person under the pointer on the picture, the dot that is closest to the pointer, within the snap distance, the distance is wider than the dot, so a small dot is easy to aim at, and the pointer can be anywhere near it, the label that says who the dot is, and how much the rest of the picture fades while a person is under the pointer, the person and their parents, siblings, partners and children stay as they are, everybody else, in the same tree and in the other trees, fades to the same low strength
let hoveredConstellationPersonId = null
let constellationSnapRadiusPixels = 16
let constellationLabelFontPixels = 12
let constellationUnrelatedFadeFactor = .18
let constellationUnrelatedLineStyle = `rgba(90, 90, 90, .08)`

// Every link between two people that have pages, written once whichever of the two lists it was found in, parents and children are one kind of link with a direction, the people are in the order of their ids so the picture is the same every time
function buildConstellationGraph() {
	let personIds = Object.keys(persons).map(Number).sort((firstId, secondId) => firstId - secondId)
	let graph = {
		personIds : personIds,
		parents : new Map(),
		children : new Map(),
		siblings : new Map(),
		partners : new Map()
	}

	for(let personId of personIds){
		for(let mapKey of [`parents`, `children`, `siblings`, `partners`]){
			graph[mapKey].set(personId, new Set())
		}
	}

	let linkParent = (parentId, childId) => {
		graph.children.get(parentId).add(childId)
		graph.parents.get(childId).add(parentId)
	}
	let linkPair = (mapKey, firstId, secondId) => {
		graph[mapKey].get(firstId).add(secondId)
		graph[mapKey].get(secondId).add(firstId)
	}

	for(let personId of personIds){
		for(let role of relationRoles){
			for(let entry of persons[personId].relations?.[role] ?? []){
				let relativeId = entry.personId == null ? null : Number(entry.personId)

				if(relativeId == null || relativeId == personId || !persons[relativeId]){
					continue
				}

				if(role == `parents`){
					linkParent(relativeId, personId)
				} else if(role == `children`){
					linkParent(personId, relativeId)
				} else {
					linkPair(role, personId, relativeId)
				}
			}
		}
	}

	return graph
}

function getConstellationNeighborIds(graph, personId) {
	return [...graph.parents.get(personId), ...graph.children.get(personId), ...graph.siblings.get(personId), ...graph.partners.get(personId)]
}

// The connected trees, found by walking the links, each tree is the list of its people by id, the biggest first, trees of the same size by their smallest id, a person with no link is a tree of one
function findConstellationComponents(graph) {
	let seenIds = new Set()
	let components = []

	for(let startId of graph.personIds){
		if(seenIds.has(startId)){
			continue
		}

		let memberIds = []
		let pendingIds = [startId]

		seenIds.add(startId)

		while(pendingIds.length > 0){
			let personId = pendingIds.pop()

			memberIds.push(personId)

			for(let neighborId of getConstellationNeighborIds(graph, personId)){
				if(!seenIds.has(neighborId)){
					seenIds.add(neighborId)
					pendingIds.push(neighborId)
				}
			}
		}

		components.push(memberIds.sort((firstId, secondId) => firstId - secondId))
	}

	return components.sort((firstMembers, secondMembers) => secondMembers.length - firstMembers.length || firstMembers[0] - secondMembers[0])
}

// The year of birth of a person, nothing when it is not known
function getConstellationKnownYear(personId) {
	let year = getPreferredDate(persons[personId], `birth`)?.year

	return typeof year == `number` && Number.isFinite(year) ? year : null
}

// A year for everybody in a tree who has none, round after round, in each round every person with no year takes the average of what the relatives that already have a year say, a parent says the year plus a generation, a child the year minus a generation, a sibling or a partner the same year, a year that was only worked out can be used in the next round, so the guess travels across many steps, the rounds are done on a copy so the order of the people never changes the answer, the answer is the years of the whole tree and which of them were worked out
function estimateConstellationYears(memberIds, graph, knownYears) {
	let years = new Map(knownYears)
	let estimatedIds = new Set()

	for(let roundIndex = 0; roundIndex < memberIds.length; roundIndex++){
		let assignments = new Map()

		for(let personId of memberIds){
			if(years.has(personId)){
				continue
			}

			let candidates = []

			for(let parentId of graph.parents.get(personId)){
				if(years.has(parentId)){
					candidates.push(years.get(parentId) + constellationGenerationYears)
				}
			}

			for(let childId of graph.children.get(personId)){
				if(years.has(childId)){
					candidates.push(years.get(childId) - constellationGenerationYears)
				}
			}

			for(let relativeId of [...graph.siblings.get(personId), ...graph.partners.get(personId)]){
				if(years.has(relativeId)){
					candidates.push(years.get(relativeId))
				}
			}

			if(candidates.length > 0){
				assignments.set(personId, Math.round(candidates.reduce((total, year) => total + year, 0) / candidates.length))
			}
		}

		if(assignments.size == 0){
			break
		}

		for(let [personId, year] of assignments){
			years.set(personId, year)
			estimatedIds.add(personId)
		}
	}

	return {
		years : years,
		estimatedIds : estimatedIds
	}
}

// The people of one tree get a place along the line, the people are put in layers by height, a layer holds the people whose heights are close, each person is pulled towards the average place of the relatives, partners and siblings harder, and then every layer is spread out so no two dots touch and moved back to the middle of what it was pulled to, the layers are done from the top and from the bottom in turn, which is what keeps the lines from crossing, the start order is the order in which the walk over the links meets the people, so a family begins in one piece, the places are returned with the smallest at zero
function arrangeConstellationMembers(memberIds, heightById, graph) {
	let sortedIds = [...memberIds].sort((firstId, secondId) => heightById.get(firstId) - heightById.get(secondId) || firstId - secondId)
	let layers = []

	for(let personId of sortedIds){
		let lastLayer = layers.at(-1)

		if(lastLayer && heightById.get(personId) - heightById.get(lastLayer[0]) <= constellationLayerThresholdPixels){
			lastLayer.push(personId)
		} else {
			layers.push([personId])
		}
	}

	let discoveryIndexById = new Map()
	let pendingIds = [sortedIds[0]]

	discoveryIndexById.set(sortedIds[0], 0)

	for(let queueIndex = 0; queueIndex < pendingIds.length; queueIndex++){
		for(let neighborId of getConstellationNeighborIds(graph, pendingIds[queueIndex])){
			if(!discoveryIndexById.has(neighborId)){
				discoveryIndexById.set(neighborId, discoveryIndexById.size)
				pendingIds.push(neighborId)
			}
		}
	}

	let xById = new Map()

	for(let layer of layers){
		layer.sort((firstId, secondId) => discoveryIndexById.get(firstId) - discoveryIndexById.get(secondId))
		layer.forEach((personId, index) => xById.set(personId, index * constellationNodeSpacingPixels))
	}

	let getPulls = (personId) => [
		...[...graph.partners.get(personId)].map((relativeId) => [relativeId, constellationPullWeights.partner]),
		...[...graph.siblings.get(personId)].map((relativeId) => [relativeId, constellationPullWeights.sibling]),
		...[...graph.parents.get(personId), ...graph.children.get(personId)].map((relativeId) => [relativeId, constellationPullWeights.family])
	]

	for(let roundIndex = 0; roundIndex < constellationRelaxationRounds; roundIndex++){
		let orderedLayers = roundIndex % 2 == 0 ? layers : [...layers].reverse()

		for(let layer of orderedLayers){
			let targets = layer.map((personId) => {
				let pulls = getPulls(personId)
				let totalWeight = pulls.reduce((total, pull) => total + pull[1], 0)

				return {
					personId : personId,
					target : totalWeight == 0 ? xById.get(personId) : pulls.reduce((total, pull) => total + xById.get(pull[0]) * pull[1], 0) / totalWeight
				}
			})

			targets.sort((firstTarget, secondTarget) => firstTarget.target - secondTarget.target || firstTarget.personId - secondTarget.personId)

			let placedPositions = []

			targets.forEach((entry, index) => {
				placedPositions.push(index == 0 ? entry.target : Math.max(entry.target, placedPositions[index - 1] + constellationNodeSpacingPixels))
			})

			let targetMean = targets.reduce((total, entry) => total + entry.target, 0) / targets.length
			let placedMean = placedPositions.reduce((total, position) => total + position, 0) / placedPositions.length

			targets.forEach((entry, index) => xById.set(entry.personId, placedPositions[index] + targetMean - placedMean))
		}
	}

	let smallestPosition = Math.min(...xById.values())

	for(let [personId, position] of xById){
		xById.set(personId, position - smallestPosition)
	}

	return xById
}

// Gaps between the lines of the years, a hundred years apart for a very long time and ten for a short one
function getConstellationYearStep(yearSpan) {
	if(yearSpan <= 60){
		return 10
	}

	if(yearSpan <= 150){
		return 25
	}

	return yearSpan <= 400 ? 50 : 100
}

// The whole picture as plain data, trees with their dots, lines and halo box, nothing is drawn here, so it can be tested, the heights come first, because the places along the line need them, a tree where nobody has a known year is worked out from one person in it and then drawn only in the band at the bottom, its height inside the band following how many generations apart its people are, a person that nothing in the tree dates is in the band too
function getConstellationDesiredHeight() {
	return Math.min(constellationMaximumHeightPixels, Math.max(constellationMinimumHeightPixels, Math.round((window.innerHeight || 900) * constellationHeightShare)))
}

function buildConstellationLayout() {
	constellationHeightPixels = getConstellationDesiredHeight()

	let graph = buildConstellationGraph()
	let components = findConstellationComponents(graph)
	let trees = components.map((memberIds) => {
		let knownYears = new Map()

		for(let personId of memberIds){
			let year = getConstellationKnownYear(personId)

			if(year !== null){
				knownYears.set(personId, year)
			}
		}

		let isDated = knownYears.size > 0
		let estimate = estimateConstellationYears(memberIds, graph, isDated ? knownYears : new Map([[memberIds[0], 0]]))

		return {
			memberIds : memberIds,
			isDated : isDated,
			years : estimate.years,
			estimatedIds : isDated ? estimate.estimatedIds : new Set(memberIds)
		}
	})

	let datedYears = trees.filter((tree) => tree.isDated).flatMap((tree) => [...tree.years.values()])
	let hasUndatedTrees = trees.some((tree) => !tree.isDated)
	let bandBottom = constellationHeightPixels - 6
	let bandTop = bandBottom - constellationBandHeightPixels
	let plotTop = constellationTopMarginPixels
	let plotBottom = hasUndatedTrees ? bandTop - 14 : constellationHeightPixels - constellationBottomMarginPixels
	let minYear = datedYears.length > 0 ? Math.min(...datedYears) : 0
	let maxYear = datedYears.length > 0 ? Math.max(...datedYears) : 0

	if(maxYear - minYear < 20){
		minYear -= 10
		maxYear += 10
	}

	let getYearHeight = (year) => plotTop + ((year - minYear) / (maxYear - minYear)) * (plotBottom - plotTop)

	for(let tree of trees){
		tree.heightById = new Map()

		if(tree.isDated){
			for(let personId of tree.memberIds){
				tree.heightById.set(personId, getYearHeight(tree.years.get(personId)))
			}

			continue
		}

		let offsets = tree.memberIds.map((personId) => tree.years.get(personId))
		let smallestOffset = Math.min(...offsets)
		let offsetSpan = Math.max(...offsets) - smallestOffset

		for(let personId of tree.memberIds){
			tree.heightById.set(personId, offsetSpan == 0 ? bandTop + constellationBandHeightPixels / 2 : bandTop + 6 + ((tree.years.get(personId) - smallestOffset) / offsetSpan) * (constellationBandHeightPixels - 12))
		}
	}

	let clusters = []
	let cursor = constellationLeftMarginPixels
	let largeTrees = trees.filter((tree) => tree.memberIds.length > 1)
	let loneTrees = trees.filter((tree) => tree.memberIds.length == 1)

	for(let tree of largeTrees){
		let xById = arrangeConstellationMembers(tree.memberIds, tree.heightById, graph)

		clusters.push(buildConstellationCluster(tree, graph, (personId) => cursor + xById.get(personId)))

		cursor += Math.max(...xById.values()) + constellationTreeGapPixels
	}

	// The people with no link are put in lanes, a person goes in the first lane whose last person is far enough above, so the strip stays as narrow as it can be and no halo reaches another
	let laneEnds = []

	for(let tree of loneTrees){
		let personId = tree.memberIds[0]
		let height = tree.heightById.get(personId)
		let laneIndex = laneEnds.findIndex((laneEnd) => height - laneEnd >= constellationLaneGapPixels)

		if(laneIndex == -1){
			laneIndex = laneEnds.length
			laneEnds.push(height)
		} else {
			laneEnds[laneIndex] = height
		}

		clusters.push(buildConstellationCluster(tree, graph, () => cursor + laneIndex * constellationLaneSpacingPixels))
	}

	let totalWidth = (loneTrees.length > 0 ? cursor + (laneEnds.length - 1) * constellationLaneSpacingPixels : cursor - constellationTreeGapPixels) + constellationRightMarginPixels + constellationHaloPaddingPixels

	let nodeByPersonId = new Map()

	for(let cluster of clusters){
		for(let node of cluster.nodes){
			nodeByPersonId.set(node.personId, node)
		}
	}

	return {
		graph : graph,
		clusters : clusters,
		nodeByPersonId : nodeByPersonId,
		totalWidth : totalWidth,
		hasUndatedTrees : hasUndatedTrees,
		bandTop : bandTop,
		bandBottom : bandBottom,
		minYear : minYear,
		maxYear : maxYear,
		hasDatedTrees : datedYears.length > 0,
		getYearHeight : getYearHeight,
		personCount : graph.personIds.length,
		treeCount : largeTrees.length,
		loneCount : loneTrees.length
	}
}

// One tree as the picture needs it, the dots with their places, the lines, and the box of the halo, a line is drawn between every parent and child, every pair of partners, and every pair of siblings who have no parent in common, because siblings that share a parent are already joined through it
function buildConstellationCluster(tree, graph, getX) {
	let nodes = tree.memberIds.map((personId) => ({
		personId : personId,
		x : getX(personId),
		y : tree.heightById.get(personId),
		genderValue : getPreferredGender(persons[personId])?.value ?? `unknown`,
		isEstimated : tree.estimatedIds.has(personId)
	}))
	let nodeById = new Map(nodes.map((node) => [node.personId, node]))
	let links = []

	for(let personId of tree.memberIds){
		for(let childId of graph.children.get(personId)){
			links.push([personId, childId])
		}

		for(let partnerId of graph.partners.get(personId)){
			if(personId < partnerId){
				links.push([personId, partnerId])
			}
		}

		for(let siblingId of graph.siblings.get(personId)){
			if(personId < siblingId && ![...graph.parents.get(personId)].some((parentId) => graph.parents.get(siblingId).has(parentId))){
				links.push([personId, siblingId])
			}
		}
	}

	let padding = constellationHaloPaddingPixels

	return {
		rootId : tree.memberIds[0],
		memberIds : tree.memberIds,
		nodes : nodes,
		nodeById : nodeById,
		links : links,
		bounds : {
			left : Math.min(...nodes.map((node) => node.x)) - padding,
			right : Math.max(...nodes.map((node) => node.x)) + padding,
			top : Math.min(...nodes.map((node) => node.y)) - padding,
			bottom : Math.max(...nodes.map((node) => node.y)) + padding
		}
	}
}

// The person and everybody directly related to them, their parents, siblings, partners and children, as the links of the page have them, the ones the user wrote and the ones the page worked out, from both sides of every link
function getConstellationDirectRelationIds(layout, personId) {
	let graph = layout.graph
	let relationIds = new Set([personId])

	if(!graph || !graph.parents.has(personId)){
		return relationIds
	}

	for(let mapKey of [`parents`, `siblings`, `partners`, `children`]){
		for(let relativeId of graph[mapKey].get(personId)){
			relationIds.add(relativeId)
		}
	}

	return relationIds
}

// The dot that is closest to a point, within the snap distance, with the tree it is in and how far away it is, nothing when no dot is near enough, a tie goes to the dot that comes first, so the answer never flickers between two dots
function findConstellationNearestNode(layout, pointX, pointY) {
	let nearest = null

	layout.clusters.forEach((cluster, clusterIndex) => {
		for(let node of cluster.nodes){
			let distance = Math.hypot(node.x - pointX, node.y - pointY)

			if(distance <= constellationSnapRadiusPixels && (!nearest || distance < nearest.distance)){
				nearest = {
					node : node,
					clusterIndex : clusterIndex,
					distance : distance
				}
			}
		}
	})

	return nearest
}

// The tree under a point, the halo box counts as the tree, so pointing near it is enough, the boxes of two trees never meet
function findConstellationClusterIndexAt(layout, pointX, pointY) {
	return layout.clusters.findIndex((cluster) => pointX >= cluster.bounds.left && pointX <= cluster.bounds.right && pointY >= cluster.bounds.top && pointY <= cluster.bounds.bottom)
}

// The tree that the directory is filtered on, as the people it holds, nothing when no tree is chosen or the chosen person is gone
function getActiveConstellationMemberIds() {
	if(activeConstellationRootId === null){
		return null
	}

	if(!persons[activeConstellationRootId]){
		activeConstellationRootId = null

		return null
	}

	return new Set(findConstellationComponents(buildConstellationGraph()).find((memberIds) => memberIds.includes(activeConstellationRootId)) ?? [])
}

// The smallest circle that holds all the points, found by adding the points one at a time and growing the circle only when a point falls outside it, a circle through two or three points is the only kind that has to be tried, a circle with no points has no size
function isPointInConstellationCircle(circle, point) {
	return Math.hypot(point.x - circle.x, point.y - circle.y) <= circle.radius + .0000001
}

function makeConstellationCircleFromTwo(firstPoint, secondPoint) {
	return {
		x : (firstPoint.x + secondPoint.x) / 2,
		y : (firstPoint.y + secondPoint.y) / 2,
		radius : Math.hypot(firstPoint.x - secondPoint.x, firstPoint.y - secondPoint.y) / 2
	}
}

function makeConstellationCircleFromThree(firstPoint, secondPoint, thirdPoint) {
	let secondX = secondPoint.x - firstPoint.x
	let secondY = secondPoint.y - firstPoint.y
	let thirdX = thirdPoint.x - firstPoint.x
	let thirdY = thirdPoint.y - firstPoint.y
	let determinant = 2 * (secondX * thirdY - secondY * thirdX)

	if(Math.abs(determinant) < .0000001){
		return [[firstPoint, secondPoint], [firstPoint, thirdPoint], [secondPoint, thirdPoint]]
			.map((pair) => makeConstellationCircleFromTwo(pair[0], pair[1]))
			.sort((firstCircle, secondCircle) => secondCircle.radius - firstCircle.radius)[0]
	}

	let secondSquare = secondX * secondX + secondY * secondY
	let thirdSquare = thirdX * thirdX + thirdY * thirdY
	let centerX = (thirdY * secondSquare - secondY * thirdSquare) / determinant
	let centerY = (secondX * thirdSquare - thirdX * secondSquare) / determinant

	return {
		x : firstPoint.x + centerX,
		y : firstPoint.y + centerY,
		radius : Math.hypot(centerX, centerY)
	}
}

function findConstellationEnclosingCircle(points) {
	let circle = null

	points.forEach((firstPoint, firstIndex) => {
		if(circle && isPointInConstellationCircle(circle, firstPoint)){
			return
		}

		circle = {
			x : firstPoint.x,
			y : firstPoint.y,
			radius : 0
		}

		for(let secondIndex = 0; secondIndex < firstIndex; secondIndex++){
			if(isPointInConstellationCircle(circle, points[secondIndex])){
				continue
			}

			circle = makeConstellationCircleFromTwo(firstPoint, points[secondIndex])

			for(let thirdIndex = 0; thirdIndex < secondIndex; thirdIndex++){
				if(!isPointInConstellationCircle(circle, points[thirdIndex])){
					circle = makeConstellationCircleFromThree(firstPoint, points[secondIndex], points[thirdIndex])
				}
			}
		}
	})

	return circle
}

// Everybody who is listed under a family name in the directory, the people with that last name and the people with that birth name, names are compared without case, accents and extra spaces, exactly as the directory groups them, so the picture and the list always agree, a person with no family name has no family to show
function getFamilyNameMemberIds(groupKey) {
	let memberIds = new Set()

	if(groupKey == ``){
		return memberIds
	}

	for(let [personId, person] of Object.entries(persons)){
		let name = getPreferredName(person)

		if(normalizeNameText(name.lastName ?? ``) == groupKey || (hasDistinctBirthName(name) && normalizeNameText(name.birthName) == groupKey)){
			memberIds.add(Number(personId))
		}
	}

	return memberIds
}

// What the row under the pointer or the keyboard stands for, a row of a person who was listed under a birth name stands for that birth name, because that is the group the row is in, the picture is drawn again at once when it changed
function syncDirectoryHighlight() {
	let focusedRowElement = directoryFocusIndex == -1 ? null : getDirectoryRows()[directoryFocusIndex]
	let rowElement = focusedRowElement ?? (hoveredDirectoryRowElement?.isConnected ? hoveredDirectoryRowElement : null)
	let personId = rowElement ? Number(rowElement.dataset.personId) : null
	let groupKey = rowElement ? rowElement.dataset.groupKey ?? `` : null

	if(personId === (directoryHighlight?.personId ?? null) && groupKey === (directoryHighlight?.groupKey ?? null)){
		return
	}

	directoryHighlight = rowElement ? {
		personId : personId,
		groupKey : groupKey,
		memberIds : getFamilyNameMemberIds(groupKey)
	} : null

	paintConstellation()
}

function traceConstellationHalo(context, bounds) {
	let width = bounds.right - bounds.left
	let height = bounds.bottom - bounds.top
	let radius = Math.min(width, height) / 2

	context.beginPath()
	context.moveTo(bounds.left + radius, bounds.top)
	context.arcTo(bounds.right, bounds.top, bounds.right, bounds.bottom, radius)
	context.arcTo(bounds.right, bounds.bottom, bounds.left, bounds.bottom, radius)
	context.arcTo(bounds.left, bounds.bottom, bounds.left, bounds.top, radius)
	context.arcTo(bounds.left, bounds.top, bounds.right, bounds.top, radius)
	context.closePath()
}

// Draws everything, the lines of the years first, then the band of the people with no dates, the links, the halos, the dots, and the ring of the person who was open, the lines are put on half pixels so they stay sharp, a dot with a guessed year is lighter, and nothing is drawn while the directory is hidden, because a hidden element has no width
function paintConstellation() {
	let canvasElement = document.getElementById(`constellationCanvas`)

	if(!canvasElement || !constellationLayout || canvasElement.parentElement.clientWidth == 0){
		return
	}

	let layout = constellationLayout
	let widthPixels = Math.max(canvasElement.parentElement.clientWidth, layout.totalWidth)
	let pixelRatio = window.devicePixelRatio || 1

	// The size of the drawing is only set when it changed, because setting it empties the canvas and allocates it again, which is slow when the picture is drawn for every row that is hovered
	if(canvasElement.style.width != `${widthPixels}px` || canvasElement.style.height != `${constellationHeightPixels}px` || canvasElement.width != Math.round(widthPixels * pixelRatio)){
		canvasElement.style.width = `${widthPixels}px`
		canvasElement.style.height = `${constellationHeightPixels}px`
		canvasElement.width = Math.round(widthPixels * pixelRatio)
		canvasElement.height = Math.round(constellationHeightPixels * pixelRatio)
	}

	// The picture starts under the strip of years, which is in front of it and stays at the left when the box scrolls
	canvasElement.style.marginLeft = document.getElementById(`constellationAxis`) ? `-${constellationAxisWidthPixels}px` : `0px`

	let context = canvasElement.getContext(`2d`)

	context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
	context.clearRect(0, 0, widthPixels, constellationHeightPixels)
	context.font = `10px sans-serif`
	context.textBaseline = `middle`

	// The lines of the years run the whole width behind the dots, the years themselves are drawn in the strip at the left, which does not scroll
	if(layout.hasDatedTrees){
		let yearStep = getConstellationYearStep(layout.maxYear - layout.minYear)

		context.lineWidth = 1
		context.strokeStyle = `rgba(150, 150, 150, .22)`

		for(let year = Math.ceil(layout.minYear / yearStep) * yearStep; year <= layout.maxYear; year += yearStep){
			let lineHeight = Math.round(layout.getYearHeight(year)) + .5

			context.beginPath()
			context.moveTo(0, lineHeight)
			context.lineTo(widthPixels, lineHeight)
			context.stroke()
		}
	}

	if(layout.hasUndatedTrees){
		context.fillStyle = `rgba(200, 200, 200, .2)`
		context.fillRect(0, layout.bandTop, widthPixels, layout.bandBottom - layout.bandTop)
	}

	// While a row is highlighted the lines fade back, except the ones between two people of the family name, which are drawn stronger, so the lineage shows through the generations
	let highlightMemberIds = directoryHighlight && directoryHighlight.memberIds.size > 0 ? directoryHighlight.memberIds : null

	// While a person is under the pointer only the person and their direct relations keep their dots, and the lines between them are drawn crisp, every other line fades
	let hoverCluster = hoveredConstellationPersonId !== null && hoveredConstellationIndex !== null ? layout.clusters[hoveredConstellationIndex] ?? null : null
	let focusIds = hoverCluster && hoverCluster.nodeById.has(hoveredConstellationPersonId) ? getConstellationDirectRelationIds(layout, hoveredConstellationPersonId) : null

	if(focusIds){
		strokeConstellationLinks(context, layout, constellationUnrelatedLineStyle, 1, (firstId, secondId) => !(focusIds.has(firstId) && focusIds.has(secondId)))
		strokeConstellationLinks(context, layout, `rgba(40, 40, 40, .85)`, 1.5, (firstId, secondId) => focusIds.has(firstId) && focusIds.has(secondId))
	} else if(highlightMemberIds){
		strokeConstellationLinks(context, layout, `rgba(90, 90, 90, .14)`, 1, (firstId, secondId) => !(highlightMemberIds.has(firstId) && highlightMemberIds.has(secondId)))
		strokeConstellationLinks(context, layout, `rgba(74, 118, 168, .75)`, 1, (firstId, secondId) => highlightMemberIds.has(firstId) && highlightMemberIds.has(secondId))
	} else {
		strokeConstellationLinks(context, layout, `rgba(90, 90, 90, .4)`, 1, () => true)
	}

	let activeMemberIds = getActiveConstellationMemberIds()

	layout.clusters.forEach((cluster, clusterIndex) => {
		let isSelected = activeMemberIds !== null && activeMemberIds.has(cluster.rootId)
		let isHovered = clusterIndex === hoveredConstellationIndex

		if(!isSelected && !isHovered){
			return
		}

		traceConstellationHalo(context, cluster.bounds)

		context.fillStyle = isSelected ? `rgba(120, 120, 120, .16)` : `rgba(200, 200, 200, ${.28 * constellationHoverProgress})`
		context.fill()
		context.lineWidth = 1.5
		context.strokeStyle = isSelected ? `rgba(60, 60, 60, .75)` : `rgba(120, 120, 120, ${.6 * constellationHoverProgress})`
		context.stroke()
	})

	// The circle around the whole family name is dashed and blue, the blue of the links of the page, so it is not taken for the grey halo of a tree, it is only drawn when two or more people share the name, because with one person the ring of that person already says it all
	let highlightedNodes = highlightMemberIds ? [...highlightMemberIds].map((personId) => layout.nodeByPersonId.get(personId)).filter((node) => node) : []

	if(highlightedNodes.length >= 2){
		let familyCircle = findConstellationEnclosingCircle(highlightedNodes)

		context.beginPath()
		context.arc(familyCircle.x, familyCircle.y, familyCircle.radius + constellationDotRadiusPixels + constellationFamilyCirclePaddingPixels, 0, Math.PI * 2)
		context.fillStyle = `rgba(74, 118, 168, .07)`
		context.fill()
		context.lineWidth = 1.5
		context.setLineDash([5, 4])
		context.strokeStyle = `rgba(74, 118, 168, .8)`
		context.stroke()
		context.setLineDash([])
	}

	let activePersonId = activeHistory.at(-1)

	for(let cluster of layout.clusters){
		for(let node of cluster.nodes){
			let isFamilyMember = highlightMemberIds !== null && highlightMemberIds.has(node.personId)
			let isDimmed = directoryHighlight !== null && highlightMemberIds !== null && !isFamilyMember && node.personId !== directoryHighlight.personId

			let isDirectRelation = focusIds !== null && node.personId !== hoveredConstellationPersonId && focusIds.has(node.personId)
			let hoverFactor = !focusIds || focusIds.has(node.personId) ? 1 : constellationUnrelatedFadeFactor

			context.globalAlpha = (isDimmed ? .2 : node.isEstimated ? .5 : 1) * hoverFactor
			context.fillStyle = constellationGenderColors[node.genderValue] ?? constellationGenderColors.unknown
			context.beginPath()
			context.arc(node.x, node.y, constellationDotRadiusPixels, 0, Math.PI * 2)
			context.fill()
			context.globalAlpha = 1

			if(isFamilyMember){
				context.save()
				context.shadowBlur = 7
				context.shadowColor = `rgba(74, 118, 168, .9)`
				context.lineWidth = 1.5
				context.strokeStyle = `rgba(74, 118, 168, .95)`
				context.beginPath()
				context.arc(node.x, node.y, constellationDotRadiusPixels + 2.5, 0, Math.PI * 2)
				context.stroke()
				context.restore()
			}

			if(isDirectRelation){
				context.lineWidth = 1.5
				context.strokeStyle = `rgba(74, 118, 168, .95)`
				context.beginPath()
				context.arc(node.x, node.y, constellationDotRadiusPixels + 3, 0, Math.PI * 2)
				context.stroke()
			}

			if(node.personId === activePersonId){
				context.lineWidth = 1.5
				context.strokeStyle = `rgba(0, 0, 0, .7)`
				context.beginPath()
				context.arc(node.x, node.y, constellationDotRadiusPixels + 3.5, 0, Math.PI * 2)
				context.stroke()
			}
		}
	}

	// The ring of the person of the row is drawn last, a white ring under a black one, so it stands out from every dot and ring around it
	let highlightedNode = directoryHighlight ? layout.nodeByPersonId.get(directoryHighlight.personId) : null

	if(highlightedNode){
		context.beginPath()
		context.arc(highlightedNode.x, highlightedNode.y, constellationDotRadiusPixels + 6, 0, Math.PI * 2)
		context.lineWidth = 4
		context.strokeStyle = `rgba(255, 255, 255, .95)`
		context.stroke()
		context.lineWidth = 2
		context.strokeStyle = `#000000`
		context.stroke()
	}

	// The person under the pointer gets a ring of their own, a white ring under a black one, so it stands out from the rings of the active person and of the family, and a small label that says who it is, so the person can be sure before opening them
	let pointedNode = hoverCluster ? hoverCluster.nodeById.get(hoveredConstellationPersonId) : null

	if(pointedNode){
		context.beginPath()
		context.arc(pointedNode.x, pointedNode.y, constellationDotRadiusPixels + 5, 0, Math.PI * 2)
		context.lineWidth = 4
		context.strokeStyle = `rgba(255, 255, 255, .95)`
		context.stroke()
		context.lineWidth = 2
		context.strokeStyle = `#000000`
		context.stroke()

		drawConstellationLabel(context, pointedNode, widthPixels)
	}

	paintConstellationAxis(layout, pixelRatio)
}

// Strokes the links that the test says yes to, one color and one width, tree by tree
function strokeConstellationLinks(context, layout, strokeStyle, lineWidth, shouldDraw) {
	context.strokeStyle = strokeStyle
	context.lineWidth = lineWidth

	for(let cluster of layout.clusters){
		let hasLink = false

		context.beginPath()

		for(let [firstId, secondId] of cluster.links){
			if(!shouldDraw(firstId, secondId)){
				continue
			}

			let firstNode = cluster.nodeById.get(firstId)
			let secondNode = cluster.nodeById.get(secondId)

			context.moveTo(Math.round(firstNode.x) + .5, Math.round(firstNode.y) + .5)
			context.lineTo(Math.round(secondNode.x) + .5, Math.round(secondNode.y) + .5)

			hasLink = true
		}

		if(hasLink){
			context.stroke()
		}
	}
}

// The strip of years at the left, a canvas of its own that is stuck to the left edge of the box that scrolls, so the years stay in view when the trees scroll sideways, its background is a frosted strip made by the style, the years are drawn at the same heights as the lines of the years of the picture, and the label of the band of the people with no dates is here too
function paintConstellationAxis(layout, pixelRatio) {
	let axisElement = document.getElementById(`constellationAxis`)

	if(!axisElement){
		return
	}

	if(axisElement.style.height != `${constellationHeightPixels}px` || axisElement.width != Math.round(constellationAxisWidthPixels * pixelRatio)){
		axisElement.style.width = `${constellationAxisWidthPixels}px`
		axisElement.style.height = `${constellationHeightPixels}px`
		axisElement.width = Math.round(constellationAxisWidthPixels * pixelRatio)
		axisElement.height = Math.round(constellationHeightPixels * pixelRatio)
	}

	let context = axisElement.getContext(`2d`)

	context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
	context.clearRect(0, 0, constellationAxisWidthPixels, constellationHeightPixels)
	context.font = `10px sans-serif`
	context.textAlign = `left`
	context.textBaseline = `middle`
	context.fillStyle = `rgba(110, 110, 110, .95)`

	if(layout.hasDatedTrees){
		let yearStep = getConstellationYearStep(layout.maxYear - layout.minYear)

		for(let year = Math.ceil(layout.minYear / yearStep) * yearStep; year <= layout.maxYear; year += yearStep){
			context.fillText(`${year}`, 6, Math.round(layout.getYearHeight(year)) + .5)
		}
	}

	if(layout.hasUndatedTrees){
		context.fillText(`No dates`, 6, layout.bandTop + (layout.bandBottom - layout.bandTop) / 2)
	}
}

// The label over a dot, the name and the years of the person in a small pill, over the dot when there is room above it and under it when there is not, and kept inside the picture on both sides
function drawConstellationLabel(context, node, widthPixels) {
	let person = persons[node.personId]

	if(!person){
		return
	}

	let nameText = getNameLabel(person)
	let lifespanText = typeof getLifespanCueText == `function` ? getLifespanCueText(person) : ``
	let paddingPixels = 7
	let gapPixels = 6
	let heightPixels = constellationLabelFontPixels + 10

	context.font = `${constellationLabelFontPixels}px sans-serif`
	context.textBaseline = `middle`
	context.textAlign = `left`

	let nameWidth = context.measureText(nameText).width
	let lifespanWidth = lifespanText == `` ? 0 : context.measureText(lifespanText).width
	let labelWidth = paddingPixels * 2 + nameWidth + (lifespanText == `` ? 0 : gapPixels + lifespanWidth)
	let left = Math.min(Math.max(node.x - labelWidth / 2, 2), Math.max(widthPixels - labelWidth - 2, 2))
	let top = node.y - constellationDotRadiusPixels - 9 - heightPixels < 2 ? node.y + constellationDotRadiusPixels + 9 : node.y - constellationDotRadiusPixels - 9 - heightPixels

	traceConstellationHalo(context, {
		left : left,
		right : left + labelWidth,
		top : top,
		bottom : top + heightPixels
	})

	context.fillStyle = `rgba(255, 255, 255, .95)`
	context.fill()
	context.lineWidth = 1
	context.strokeStyle = `rgba(120, 120, 120, .55)`
	context.stroke()

	context.fillStyle = `#111111`
	context.fillText(nameText, left + paddingPixels, top + heightPixels / 2)

	if(lifespanText != ``){
		context.fillStyle = `#808080`
		context.fillText(lifespanText, left + paddingPixels + nameWidth + gapPixels, top + heightPixels / 2)
	}
}

// The halo fades in over a short time when the pointer comes to a tree
function stepConstellationAnimation(timeMilliseconds) {
	constellationAnimationFrame = null
	constellationHoverProgress = Math.min(1, (timeMilliseconds - constellationHoverStartMilliseconds) / constellationFadeMilliseconds)

	paintConstellation()

	if(constellationHoverProgress < 1){
		constellationAnimationFrame = requestAnimationFrame(stepConstellationAnimation)
	}
}

// The tree and the person that are under the pointer, a new tree fades its halo in, and a new person in the same tree only draws the picture again at once, so the ring follows the pointer without lag
function setConstellationHover(clusterIndex, personId) {
	if(clusterIndex === hoveredConstellationIndex && personId === hoveredConstellationPersonId){
		return
	}

	let hasClusterChanged = clusterIndex !== hoveredConstellationIndex

	hoveredConstellationIndex = clusterIndex
	hoveredConstellationPersonId = personId

	if(!hasClusterChanged){
		paintConstellation()

		return
	}

	constellationHoverProgress = clusterIndex === null ? 1 : 0
	constellationHoverStartMilliseconds = performance.now()

	if(constellationAnimationFrame !== null){
		cancelAnimationFrame(constellationAnimationFrame)

		constellationAnimationFrame = null
	}

	if(clusterIndex === null){
		paintConstellation()
	} else {
		constellationAnimationFrame = requestAnimationFrame(stepConstellationAnimation)
	}
}

function setHoveredConstellationIndex(clusterIndex) {
	setConstellationHover(clusterIndex, null)
}

function getConstellationPointerPosition(event) {
	let rectangle = document.getElementById(`constellationCanvas`).getBoundingClientRect()

	return {
		x : event.clientX - rectangle.left,
		y : event.clientY - rectangle.top
	}
}

// The dot that is closest to the pointer is the one that is pointed at, and its tree is the tree that is hovered, with no dot near, the tree whose box the pointer is in is hovered, as before, and with nothing near the cursor stays an arrow
function handleConstellationPointerMove(event) {
	let position = getConstellationPointerPosition(event)
	let nearest = findConstellationNearestNode(constellationLayout, position.x, position.y)
	let clusterIndex = nearest ? nearest.clusterIndex : findConstellationClusterIndexAt(constellationLayout, position.x, position.y)

	document.getElementById(`constellationCanvas`).style.cursor = clusterIndex == -1 ? `default` : `pointer`

	setConstellationHover(clusterIndex == -1 ? null : clusterIndex, nearest ? nearest.node.personId : null)
}

// Clicking near a dot opens that person, the directory closes as it does when a person of the list is clicked, a click in a tree where no dot is near filters the directory to that tree, clicking the tree that is chosen, or the empty space, shows everybody again, a tap on a phone has no pointer before it, so the dot is looked for at the place of the tap
function handleConstellationClick(event) {
	let position = getConstellationPointerPosition(event)
	let nearest = findConstellationNearestNode(constellationLayout, position.x, position.y)

	if(nearest){
		viewPerson(nearest.node.personId)

		return
	}

	let clusterIndex = findConstellationClusterIndexAt(constellationLayout, position.x, position.y)
	let activeMemberIds = getActiveConstellationMemberIds()

	if(clusterIndex == -1 || (activeMemberIds !== null && activeMemberIds.has(constellationLayout.clusters[clusterIndex].rootId))){
		showAllConstellationTrees()

		return
	}

	activeConstellationRootId = constellationLayout.clusters[clusterIndex].rootId

	clearDirectoryFocus()
	renderDirectory()
}

function showAllConstellationTrees() {
	if(activeConstellationRootId === null){
		return
	}

	activeConstellationRootId = null

	clearDirectoryFocus()
	renderDirectory()
}

// The line under the picture, what it is and how to use it, and when a tree is chosen, whose tree it is with the number of people and the button that shows all trees again, the tree is named after its oldest person
function buildConstellationStatusHtml(layout) {
	let activeMemberIds = getActiveConstellationMemberIds()

	if(activeMemberIds === null){
		return `<span class="hint">${layout.treeCount} ${layout.treeCount == 1 ? `family tree` : `family trees`}${layout.loneCount > 0 ? `, ${layout.loneCount} unconnected` : ``} \u00b7 height is year of birth, lighter dots are estimated \u00b7 point at a dot to see who it is and click to open them, click in a tree to show only its people</span>`
	}

	let namedId = [...activeMemberIds].sort((firstId, secondId) => (getConstellationKnownYear(firstId) ?? Infinity) - (getConstellationKnownYear(secondId) ?? Infinity) || firstId - secondId)[0]

	return `<span class="filter">Showing the tree of ${escapeHtml(getNameLabel(persons[namedId]))} \u00b7 ${activeMemberIds.size} ${activeMemberIds.size == 1 ? `person` : `people`}</span><span class="clearTree" onclick="showAllConstellationTrees()">Show All Trees \u00d7</span>`
}

// The picture sits under the header and the tag bar, above the groups, a directory with nobody in it has no picture, and a tree that has none of the people with the chosen tag says so where the list would be
let originalRenderDirectoryForConstellation = renderDirectory

// Asking for the chosen tree first drops it when its people are gone, so the status line and the list agree

renderDirectory = () => {
	getActiveConstellationMemberIds()

	originalRenderDirectoryForConstellation()

	let groupsElement = document.querySelector(`#directory > .groups`)

	if(!groupsElement){
		constellationLayout = null
		hoveredDirectoryRowElement = null
		directoryHighlight = null

		return
	}

	constellationLayout = buildConstellationLayout()
	hoveredConstellationIndex = null
	hoveredConstellationPersonId = null
	constellationHoverProgress = 1
	hoveredDirectoryRowElement = null
	directoryHighlight = null

	groupsElement.insertAdjacentHTML(`beforebegin`, `<div class="constellation"><div class="scroller"><canvas id="constellationAxis" aria-hidden="true"></canvas><canvas id="constellationCanvas" aria-label="Family constellation, every person is a dot and the height is the year of birth"></canvas></div><div class="status">${buildConstellationStatusHtml(constellationLayout)}</div></div>`)

	if(groupsElement.children.length == 0){
		groupsElement.insertAdjacentHTML(`beforeend`, `<div class="noMatch">Nobody in this family tree has the chosen tag.</div>`)
	}

	let canvasElement = document.getElementById(`constellationCanvas`)

	canvasElement.addEventListener(`mousemove`, handleConstellationPointerMove)
	canvasElement.addEventListener(`mouseleave`, () => setHoveredConstellationIndex(null))
	canvasElement.addEventListener(`click`, handleConstellationClick)

	if(isDirectoryOpen()){
		paintConstellation()
	}
}

// Opening the directory from the toolbar shows every tree, like the tag filter does, and the picture is drawn once the directory is visible, because it is drawn into a hidden element before that
let originalOpenDirectoryForConstellation = openDirectory

openDirectory = () => {
	activeConstellationRootId = null

	originalOpenDirectoryForConstellation()
}

let originalSetDirectoryVisibleForConstellation = setDirectoryVisible

setDirectoryVisible = (isVisible) => {
	originalSetDirectoryVisibleForConstellation(isVisible)

	if(isVisible){
		paintConstellation()
	} else {
		hoveredDirectoryRowElement = null
		directoryHighlight = null
	}
}

// Every row says which family name group it is listed under, in the same form the groups use, a row under a birth name is in the group of the birth name, the row is found again by this when the pointer or the keyboard is on it
let originalBuildDirectoryPersonHtmlForConstellation = buildDirectoryPersonHtml

buildDirectoryPersonHtml = (entry) => originalBuildDirectoryPersonHtmlForConstellation(entry).replace(`<div class="person`, () => `<div data-group-key="${escapeHtml(normalizeNameText(entry.groupName ?? ``))}" class="person`)

// The keyboard moves the highlight with the row, and giving up the row hands the highlight back to the row under the pointer, which is nothing when the pointer is elsewhere
let originalSetDirectoryFocusForConstellation = setDirectoryFocus

setDirectoryFocus = (index) => {
	originalSetDirectoryFocusForConstellation(index)

	syncDirectoryHighlight()
}

let originalClearDirectoryFocusForConstellation = clearDirectoryFocus

clearDirectoryFocus = () => {
	originalClearDirectoryFocusForConstellation()

	syncDirectoryHighlight()
}

// The rows are watched from the directory itself, because the rows are drawn again every time, the pointer coming to a row highlights it, the pointer leaving the list for anything that is not in the list clears it, and going between two rows, over the gap or a heading, does not make it flicker
let directoryElementForConstellation = document.getElementById(`directory`)

directoryElementForConstellation.addEventListener(`mouseover`, (event) => {
	let rowElement = event.target.closest?.(`.groups .person`)

	if(rowElement){
		hoveredDirectoryRowElement = rowElement

		syncDirectoryHighlight()
	}
})

directoryElementForConstellation.addEventListener(`mouseout`, (event) => {
	if(!event.relatedTarget?.closest?.(`#directory > .groups`)){
		hoveredDirectoryRowElement = null

		syncDirectoryHighlight()
	}
})

// The people of the chosen tree are the only ones kept in the groups, together with the tag filter of tags.js, the cross-references under a birth name stay for the same people, and a group that is left with nobody is dropped
let originalGetDirectoryGroupsForConstellation = getDirectoryGroups

getDirectoryGroups = () => {
	let groups = originalGetDirectoryGroupsForConstellation()
	let activeMemberIds = getActiveConstellationMemberIds()

	if(activeMemberIds === null){
		return groups
	}

	return groups
		.map((group) => ({
			...group,
			entries : group.entries.filter((entry) => activeMemberIds.has(entry.personId))
		}))
		.filter((group) => group.entries.length > 0)
}

// A directory that changes size draws the picture again, and a window that became lower or taller changes the height of the picture, which needs the layout again, the people stay where they were in the list, only the heights of the dots change
new ResizeObserver(() => {
	if(!isDirectoryOpen()){
		return
	}

	if(constellationLayout && getConstellationDesiredHeight() != constellationHeightPixels){
		constellationLayout = buildConstellationLayout()
	}

	paintConstellation()
}).observe(directoryElementForConstellation)
