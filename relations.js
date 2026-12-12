// The relations of a person are kept on the person as relations = { parents, siblings, partners, children, blockedInferences }, each of the four is a list of entries, an entry is { personId, variants, preferredVariantIndex } for someone who has a page, or { text, variants, preferredVariantIndex } for someone only written down as plain text, the variants are the sources that disagree or agree, each is { subtype, links, note, isAutoInferred, inferenceId, derivedFrom, isQuestioned }, a variant is either typed in by the user or worked out by the page from the parents that were entered, which is isAutoInferred, a typed variant that the page worked out the same kind of link for carries that as hasInference, inferenceId, derivedFrom and inferenceNote instead of getting a second variant next to it, blockedInferences is optional and is a list of role:targetId texts for links that the user removed after the page worked them out, the page does not work those out again until that person is added by hand under that role, and a person with no relations at all has no such property
let relationRoles = [`parents`, `siblings`, `partners`, `children`]
let relationRoleLabels = {
	parents : `Parents`,
	siblings : `Siblings`,
	partners : `Partners`,
	children : `Children`
}
let relationRoleSingularLabels = {
	parents : `parent`,
	siblings : `sibling`,
	partners : `partner`,
	children : `child`
}

// Which kinds of link each role can have, a half sibling only exists between siblings, and a partner link is married or partner, which is a pair who were together
let relationSubtypes = {
	parents : [`biological`, `step`, `non-biological`, `unknown`],
	siblings : [`biological`, `half`, `step`, `non-biological`, `unknown`],
	partners : [`married`, `partner`, `unknown`],
	children : [`biological`, `step`, `non-biological`, `unknown`]
}
let relationSubtypeLabels = {
	biological : `Biological`,
	half : `Half`,
	step : `Step`,
	[`non-biological`] : `Non-biological`,
	married : `Married`,
	partner : `Partner`,
	unknown : `Unknown`
}

// Plain text relatives found by their normalised name, so one click can offer to link every written down copy of the same name to a new page, it is rebuilt whenever the people are loaded or the relations change
let plainTextRelationIndex = {}

// The dialog works on copies of all three lists, so Cancel throws every change away, entries is the copy of every role, and the selection is the entry and the source of the side on show, addedKeys are the role:personId texts of the people who were added by hand in the dialog, so saving can let the page work those out again
let relationsDraft = {
	personId : null,
	role : `parents`,
	entries : {
		parents : [],
		siblings : [],
		children : []
	},
	selectedEntryIndex : 0,
	selectedVariantIndex : 0,
	addedKeys : new Set(),
	confirmedKeys : new Set()
}

function getBlankRelationVariant() {
	return {
		subtype : `unknown`,
		links : [],
		note : null,
		isAutoInferred : false,
		inferenceId : null,
		derivedFrom : null,
		isQuestioned : false
	}
}

// The property is only created when there is something to put in it, and every list is there once it exists
function ensureRelations(person) {
	if(!person.relations){
		person.relations = {
			parents : [],
			siblings : [],
			partners : [],
			children : []
		}
	}

	for(let role of relationRoles){
		if(!Array.isArray(person.relations[role])){
			person.relations[role] = []
		}
	}

	return person.relations
}

// A person whose lists are all empty has no relations property, the same as a person who never had any, unless links are still kept from being worked out, an empty list of those is dropped
function cleanupRelations(person) {
	if(!person.relations){
		return
	}

	if(Array.isArray(person.relations.blockedInferences) && person.relations.blockedInferences.length == 0){
		delete person.relations.blockedInferences
	}

	if(!person.relations.blockedInferences && relationRoles.every((role) => (person.relations[role] ?? []).length == 0)){
		delete person.relations
	}
}

function getReciprocalRole(role) {
	if(role == `parents`){
		return `children`
	}

	if(role == `children`){
		return `parents`
	}

	return role
}

// A link the user took away after the page worked it out is written as role:targetId, which is the role on the list of the person and the person who was on it
function buildBlockedInferenceKey(role, targetId) {
	return `${role}:${targetId}`
}

function isInferenceBlocked(person, role, targetId) {
	return (person.relations?.blockedInferences ?? []).includes(buildBlockedInferenceKey(role, targetId))
}

// From now on the page does not work out this link for this person, the key is only written once
function blockInference(person, role, targetId) {
	let relations = ensureRelations(person)
	let key = buildBlockedInferenceKey(role, targetId)

	if(!Array.isArray(relations.blockedInferences)){
		relations.blockedInferences = []
	}

	if(!relations.blockedInferences.includes(key)){
		relations.blockedInferences.push(key)
	}
}

// A link that is added by hand again is worked out normally again, so its key is taken out, and the list goes when nothing is left in it
function unblockInference(person, role, targetId) {
	let blockedInferences = person.relations?.blockedInferences

	if(!Array.isArray(blockedInferences)){
		return
	}

	person.relations.blockedInferences = blockedInferences.filter((key) => key != buildBlockedInferenceKey(role, targetId))

	if(person.relations.blockedInferences.length == 0){
		delete person.relations.blockedInferences
	}
}

function findRelationEntry(person, role, personId) {
	return person.relations?.[role]?.find((entry) => entry.personId === personId)
}

// The role under which a person is linked to another, whichever it is, or null when they are not linked
function getLinkedRole(person, personId) {
	return relationRoles.find((role) => findRelationEntry(person, role, personId)) ?? null
}

// The source that the page shows for an entry, which is the starred one
function getPreferredRelationVariant(entry) {
	return entry.variants[entry.preferredVariantIndex] ?? entry.variants[0] ?? null
}

function getManualVariants(entry) {
	return entry.variants.filter((variant) => !variant.isAutoInferred)
}

// The sources that the page worked out and that still hold, on their own or carried by a typed source, one that was flagged as questioned is not counted because it was going to go anyway
function getUnquestionedInferences(entry) {
	return entry.variants.filter((variant) => (variant.isAutoInferred || variant.hasInference === true) && !variant.isQuestioned)
}

// What the page worked out belongs to the list it was worked out for, so a copy of a typed source for someone else, or for a name written as plain text, is made without it
function copyVariantWithoutInference(variant) {
	let copy = { ...variant, links : [...(variant.links ?? [])] }

	if(variant.date){
		copy.date = { ...variant.date }
	}

	if(variant.endDate){
		copy.endDate = { ...variant.endDate }
	}

	delete copy.hasInference
	delete copy.inferenceNote

	copy.inferenceId = null
	copy.derivedFrom = null
	copy.isQuestioned = false

	return copy
}

// A typed source and a source that the page worked out on its own for the same kind of link are one source, so the standalone inferred one is taken off the entry and, when it still held, what it worked out goes onto the typed source, the star moves to the typed source when it was on the one that went, this is for an entry whose typed sources may have just been added or changed to a kind of link that the page had already worked out
function absorbDuplicateInferences(entry) {
	let preferredVariant = entry.variants[entry.preferredVariantIndex]
	let keptVariants = []

	for(let variant of entry.variants){
		let carrier = variant.isAutoInferred ? entry.variants.find((otherVariant) => !otherVariant.isAutoInferred && otherVariant.subtype === variant.subtype) : null

		if(!carrier){
			keptVariants.push(variant)

			continue
		}

		if(!variant.isQuestioned && carrier.hasInference !== true && carrier.isConfirmed !== true){
			carrier.hasInference = true
			carrier.inferenceId = variant.inferenceId
			carrier.derivedFrom = variant.derivedFrom
			carrier.inferenceNote = variant.note
			carrier.isQuestioned = false
		}
	}

	if(keptVariants.length == entry.variants.length){
		return
	}

	entry.variants = keptVariants
	entry.preferredVariantIndex = Math.max(keptVariants.includes(preferredVariant) ? keptVariants.indexOf(preferredVariant) : keptVariants.findIndex((variant) => !variant.isAutoInferred && variant.subtype === preferredVariant?.subtype), 0)
}

// The second line of a source in the relations dialog, the note first, then what the page worked out when a typed source carries it, then the links
function buildRelationVariantExtraHtml(variant) {
	return buildVariantExtraHtml({
		...variant,
		note : [getPartnerDatesText(variant), variant.note, variant.hasInference === true ? variant.inferenceNote : null].filter((part) => part).join(` \u00b7 `) || null
	})
}

function getRelationEntryLabel(entry) {
	if(entry.isNew){
		return getPendingPersonName(entry)
	}

	return entry.personId == null ? entry.text : getNameLabel(persons[entry.personId])
}

// Only the sources typed in by the user are mirrored, the parents of a person are their parents and that person is a child of theirs, a sibling is a sibling both ways, the sources inferred by the page are worked out on each side on their own and are never copied, the star follows the same source when it is a typed one and otherwise stays where it was on the other side, a person who gets an entry on the other side for the first time is added by hand there, so the page may work that link out again
function syncReciprocalRelation(ownerId, role, targetId) {
	let owner = persons[ownerId]
	let target = persons[targetId]

	if(!owner || !target){
		return
	}

	let ownerEntry = findRelationEntry(owner, role, targetId)
	let manualVariants = ownerEntry ? getManualVariants(ownerEntry) : []

	if(manualVariants.length == 0){
		removeReciprocalRelation(ownerId, role, targetId)

		return
	}

	let reciprocalRole = getReciprocalRole(role)
	let otherRole = getLinkedRole(target, ownerId)

	// A person that is already linked to the other under a different role is left as it is, so one person is never linked twice
	if(otherRole && otherRole != reciprocalRole){
		return
	}

	let targetEntry = findRelationEntry(target, reciprocalRole, ownerId)

	if(!targetEntry){
		unblockInference(target, reciprocalRole, ownerId)

		targetEntry = {
			personId : ownerId,
			variants : [],
			preferredVariantIndex : 0
		}

		ensureRelations(target)[reciprocalRole].push(targetEntry)
	}

	let copies = manualVariants.map((variant) => {
		let copy = copyVariantWithoutInference(variant)

		delete copy.hasConflict

		return copy
	})
	let autoVariants = targetEntry.variants.filter((variant) => variant.isAutoInferred && !copies.some((copy) => copy.isConfirmed === true && copy.subtype === variant.subtype))
	let oldPreferredVariant = targetEntry.variants[targetEntry.preferredVariantIndex]
	let manualPreferredIndex = manualVariants.indexOf(ownerEntry.variants[ownerEntry.preferredVariantIndex])

	targetEntry.variants = [...copies, ...autoVariants]
	targetEntry.preferredVariantIndex = manualPreferredIndex != -1 ? manualPreferredIndex : Math.max(targetEntry.variants.indexOf(oldPreferredVariant), 0)
}

// Takes the typed sources of the owner out of the other side, an entry that is left with nothing is removed, and one that still has inferred sources stays with those
function removeReciprocalRelation(ownerId, role, targetId) {
	let target = persons[targetId]

	if(!target){
		return
	}

	let reciprocalRole = getReciprocalRole(role)
	let targetEntry = findRelationEntry(target, reciprocalRole, ownerId)

	if(!targetEntry){
		return
	}

	let oldPreferredVariant = targetEntry.variants[targetEntry.preferredVariantIndex]

	targetEntry.variants = targetEntry.variants.filter((variant) => variant.isAutoInferred)

	if(targetEntry.variants.length == 0){
		target.relations[reciprocalRole] = target.relations[reciprocalRole].filter((entry) => entry !== targetEntry)
	} else {
		targetEntry.preferredVariantIndex = Math.max(targetEntry.variants.indexOf(oldPreferredVariant), 0)
	}

	cleanupRelations(target)
}

// A date that a partner link can have, the marriage or union, and the end of it when the pair have separated, it is a partial date like a birth, { year, month, day }, any part may be unknown, a day needs a month and has to exist in that month, and the answer is null when nothing is known, so a link with no dates has no date property at all
function sanitizePartnerDate(date) {
	if(!isPlainObject(date)){
		return null
	}

	let year = Number.isInteger(date.year) && date.year >= 0 && date.year <= 9999 ? date.year : null
	let month = Number.isInteger(date.month) && date.month >= 1 && date.month <= 12 ? date.month : null
	let day = month != null && Number.isInteger(date.day) && date.day >= 1 && date.day <= getDaysInMonth(year ?? 2000, month) ? date.day : null

	if(year == null && month == null){
		return null
	}

	return {
		year : year,
		month : month,
		day : day
	}
}

// The years of a partner link as the profile shows them, the year of the marriage or union, or the span of years when the pair have separated, a year that is not known is a question mark, and the answer is an empty text when there is no year at all
function getPartnerYearsText(variant) {
	let startYear = variant?.date?.year ?? null
	let endYear = variant?.subtype == `separated` ? variant?.endDate?.year ?? null : null

	if(startYear == null && endYear == null){
		return ``
	}

	return endYear == null ? `${startYear}` : `${startYear ?? `?`}\u2013${endYear}`
}

// The dates of a partner link written out in full for the dialog, Married or Since for the first one and Separated for the second, an empty text when there are none
function getPartnerDatesText(variant) {
	let startText = variant.date ? `${variant.subtype == `married` ? `Married` : `Since`} ${formatDateText(variant.date)}` : ``
	let endText = variant.subtype == `separated` && variant.endDate ? `Separated ${formatDateText(variant.endDate)}` : ``

	return [startText, endText].filter((part) => part != ``).join(` \u00b7 `)
}

// The boxes of the dates as the text that was typed, kept for each source of the dialog, so a date that is half typed or not valid is not lost when another source is selected, the dates on the source itself only change when what is typed is valid
let relationsDateInputs = new WeakMap()

function getPartnerDateInputTexts(variant, dateKey) {
	let typedTexts = relationsDateInputs.get(variant)?.[dateKey]

	if(typedTexts){
		return typedTexts
	}

	let date = variant[dateKey]

	return {
		day : date?.day == null ? `` : `${date.day}`,
		month : date?.month == null ? `` : `${date.month}`,
		year : date?.year == null ? `` : `${date.year}`.padStart(4, `0`)
	}
}

// What is wrong with the dates typed for a partner source, as one text with the name of the date in front, or an empty text, the rules are the ones of the birth and death dates, and the second date is only checked for a source that has separated
function getPartnerDatesIssue(variant) {
	for(let [dateKey, label] of [[`date`, variant.subtype == `married` ? `Married` : `Since`], [`endDate`, `Separated`]]){
		if(dateKey == `endDate` && variant.subtype != `separated`){
			continue
		}

		let typedTexts = getPartnerDateInputTexts(variant, dateKey)
		let issue = getDateIssue(typedTexts.day, typedTexts.month, typedTexts.year)

		if(issue != ``){
			return `${label}: ${issue}`
		}
	}

	return ``
}

// Writes the boxes of the dates into the selected partner source, the typed text is always kept, and a date is only written to the source when it is valid, an empty date takes the date off, and a source that has not separated has no second date
function syncPartnerDatesFromForm(variant) {
	let typedInputs = {}

	for(let [dateKey, prefix] of [[`date`, `relationsDate`], [`endDate`, `relationsEndDate`]]){
		typedInputs[dateKey] = {
			day : document.getElementById(`${prefix}Day`).value.trim(),
			month : document.getElementById(`${prefix}Month`).value.trim(),
			year : document.getElementById(`${prefix}Year`).value.trim()
		}
	}

	relationsDateInputs.set(variant, typedInputs)

	// The place of the marriage or the union is written to the source as typed, an empty box takes it off
	let placeName = normalizePlaceName(document.getElementById(`relationsPlace`).value)

	if(placeName == ``){
		delete variant.place
	} else {
		variant.place = placeName
	}

	for(let dateKey of [`date`, `endDate`]){
		let typedTexts = typedInputs[dateKey]

		if(dateKey == `endDate` && variant.subtype != `separated`){
			delete variant.endDate

			continue
		}

		if(getDateIssue(typedTexts.day, typedTexts.month, typedTexts.year) != ``){
			continue
		}

		let date = sanitizePartnerDate({
			year : typedTexts.year == `` ? null : Number(typedTexts.year),
			month : typedTexts.month == `` ? null : Number(typedTexts.month),
			day : typedTexts.day == `` ? null : Number(typedTexts.day)
		})

		if(date){
			variant[dateKey] = date
		} else {
			delete variant[dateKey]
		}
	}
}

// Fills the boxes of the dates from the selected source, a source with no dates empties them
function fillPartnerDatesForm(variant) {
	document.getElementById(`relationsPlace`).value = variant?.place ?? ``
	document.getElementById(`relationsPlaceSuggestions`).innerHTML = ``

	for(let [dateKey, prefix] of [[`date`, `relationsDate`], [`endDate`, `relationsEndDate`]]){
		let typedTexts = variant ? getPartnerDateInputTexts(variant, dateKey) : {
			day : ``,
			month : ``,
			year : ``
		}

		document.getElementById(`${prefix}Day`).value = typedTexts.day
		document.getElementById(`${prefix}Month`).value = typedTexts.month
		document.getElementById(`${prefix}Year`).value = typedTexts.year
	}
}

// What a person written into a file by hand or by an older version may hold is made safe, entries of people that no longer exist are dropped, a person is only linked once under one role, every source gets all its parts, a single link of an older version becomes a list of links, and a subtype that the role does not have becomes unknown
function sanitizeRelationVariant(role, variant) {
	let blankVariant = getBlankRelationVariant()
	// The kind separated is gone, a link of that kind in a file or a backup becomes a plain partner link, and the date of the separation is dropped with it
	let subtype = variant.subtype == `separated` && role == `partners` ? `partner` : relationSubtypes[role].includes(variant.subtype) ? variant.subtype : `unknown`
	let date = role == `partners` ? sanitizePartnerDate(variant.date) : null
	let endDate = null

	return {
		subtype : subtype,
		links : sanitizeLinks(variant),
		note : typeof variant.note == `string` && variant.note != `` ? variant.note : null,
		...(variant.isAutoInferred !== true && typeof variant.note == `string` && variant.note != `` ? buildSourceEntriesField(variant.note, variant.sourceEntries, variant.sourceAddedAt) : {}),
		isAutoInferred : variant.isAutoInferred === true,
		inferenceId : typeof variant.inferenceId == `string` ? variant.inferenceId : blankVariant.inferenceId,
		derivedFrom : Array.isArray(variant.derivedFrom) ? variant.derivedFrom.filter((key) => typeof key == `string`) : blankVariant.derivedFrom,
		isQuestioned : variant.isQuestioned === true,
		...(variant.isAutoInferred !== true && variant.hasInference === true ? { hasInference : true, inferenceNote : typeof variant.inferenceNote == `string` ? variant.inferenceNote : null } : {}),
		...(variant.isAutoInferred !== true && variant.isConfirmed === true ? { isConfirmed : true } : {}),
		...(date ? { date : date } : {}),
		...(endDate ? { endDate : endDate } : {}),
		...(role == `partners` && typeof variant.place == `string` && normalizePlaceName(variant.place) != `` ? { place : normalizePlaceName(variant.place) } : {}),
		...(variant.hasConflict === true ? { hasConflict : true } : {})
	}
}

function sanitizeRelations(person) {
	if(!isPlainObject(person.relations)){
		delete person.relations

		return
	}

	let cleanedRelations = {
		parents : [],
		siblings : [],
		partners : [],
		children : []
	}
	let linkedPersonIds = new Set()

	for(let role of relationRoles){
		for(let entry of Array.isArray(person.relations[role]) ? person.relations[role] : []){
			if(!isPlainObject(entry)){
				continue
			}

			let personId = Number(entry.personId)
			let hasPerson = entry.personId != null && Number.isInteger(personId) && persons[personId] && persons[personId] !== person
			let hasText = typeof entry.text == `string` && entry.text.trim() != ``

			if(!hasPerson && !hasText){
				continue
			}

			if(hasPerson && linkedPersonIds.has(personId)){
				continue
			}

			let variants = (Array.isArray(entry.variants) ? entry.variants : [])
				.filter(isPlainObject)
				.map((variant) => sanitizeRelationVariant(role, variant))

			if(variants.length == 0){
				variants.push(getBlankRelationVariant())
			}

			let preferredVariantIndex = Number.isInteger(entry.preferredVariantIndex) && variants[entry.preferredVariantIndex] ? entry.preferredVariantIndex : 0

			if(hasPerson){
				linkedPersonIds.add(personId)
			}

			cleanedRelations[role].push(hasPerson ? {
				personId : personId,
				variants : variants,
				preferredVariantIndex : preferredVariantIndex
			} : {
				text : entry.text.trim(),
				variants : variants,
				preferredVariantIndex : preferredVariantIndex
			})
		}
	}

	// The links kept from being worked out are only role:personId texts of people who still exist and who are not the person themselves, each once
	let blockedInferences = [...new Set(Array.isArray(person.relations.blockedInferences) ? person.relations.blockedInferences : [])].filter((key) => {
		if(typeof key != `string` || !/^(parents|siblings|partners|children):\d+$/.test(key)){
			return false
		}

		let blockedPerson = persons[Number(key.split(`:`)[1])]

		return Boolean(blockedPerson) && blockedPerson !== person
	})

	if(blockedInferences.length > 0){
		cleanedRelations.blockedInferences = blockedInferences
	}

	person.relations = cleanedRelations

	cleanupRelations(person)
}

// A link used in a derivation is written as role:ownerId:targetId:subtype, which is the entry on the list of the owner that has the target in that role, with the kind of link it had when it was used
function buildDerivationKey(role, ownerId, targetId, subtype) {
	return `${role}:${ownerId}:${targetId}:${subtype}`
}

function parseDerivationKey(key) {
	let [role, ownerText, targetText, subtype] = `${key}`.split(`:`)
	let ownerId = Number(ownerText)
	let targetId = Number(targetText)

	if(!relationRoles.includes(role) || !Number.isInteger(ownerId) || !Number.isInteger(targetId) || !subtype){
		return null
	}

	return {
		role : role,
		ownerId : ownerId,
		targetId : targetId,
		subtype : subtype
	}
}

// A link is active when it is the starred source of its entry, with that kind of link, and has not been questioned, a link that a person typed in is active as it is, a link that the page worked out is only active when everything it was worked out from is still active, and a link that is found again while checking itself is not active, so two links that were only ever worked out from each other cannot keep each other alive once what they came from is gone
function isDerivationKeyActive(key, visitedKeys) {
	let parsedKey = parseDerivationKey(key)

	if(!parsedKey || visitedKeys.has(key) || !persons[parsedKey.ownerId]){
		return false
	}

	let entry = findRelationEntry(persons[parsedKey.ownerId], parsedKey.role, parsedKey.targetId)
	let variant = entry ? getPreferredRelationVariant(entry) : null

	if(!variant || variant.subtype != parsedKey.subtype || variant.isQuestioned){
		return false
	}

	if(!variant.isAutoInferred){
		return true
	}

	return isDerivationActive(variant.derivedFrom, new Set([...visitedKeys, key]))
}

// Every link in the list has to be active, the keys can be about parents or about siblings, or about children
function isDerivationActive(derivedFrom, visitedKeys = new Set()) {
	return Array.isArray(derivedFrom) && derivedFrom.every((key) => isDerivationKeyActive(key, visitedKeys))
}

function isActiveLink(role, ownerId, targetId, subtype) {
	return isDerivationKeyActive(buildDerivationKey(role, ownerId, targetId, subtype), new Set())
}

// Everyone who has a page that is an active biological link in a role of a person
function getActiveBiologicalIds(role, ownerId) {
	return (persons[ownerId]?.relations?.[role] ?? [])
		.filter((entry) => entry.personId != null && isActiveLink(role, ownerId, entry.personId, `biological`))
		.map((entry) => entry.personId)
}

// The parents that count for working out siblings are the ones in the starred source of each parent entry that has a page and is active, a parent whose starred source is unknown does not count, the result is a map from the id of the parent to the subtype
function getActiveRelationParents(personId) {
	let activeParents = new Map()

	for(let entry of persons[personId]?.relations?.parents ?? []){
		let variant = getPreferredRelationVariant(entry)

		if(entry.personId == null || entry.personId === personId || !persons[entry.personId] || !variant || variant.subtype == `unknown` || !isActiveLink(`parents`, personId, entry.personId, variant.subtype)){
			continue
		}

		activeParents.set(entry.personId, variant.subtype)
	}

	return activeParents
}

// The parents of everyone are worked out for a whole pass, and from them who the children of each parent are, the context is built again whenever something changed, because a parent that was worked out from a sibling is a parent that the next step can use
function buildInferenceContext() {
	let parentMaps = new Map()
	let childrenByParent = new Map()

	for(let id of Object.keys(persons)){
		let personId = Number(id)
		let parentMap = getActiveRelationParents(personId)

		parentMaps.set(personId, parentMap)

		for(let parentId of parentMap.keys()){
			if(!childrenByParent.has(parentId)){
				childrenByParent.set(parentId, new Set())
			}

			childrenByParent.get(parentId).add(personId)
		}
	}

	return {
		parentMaps : parentMaps,
		childrenByParent : childrenByParent
	}
}

// Each of two children having another biological parent of their own, and those being different people, is what makes a shared parent a half sibling link, all four places for a biological parent are then taken and only one of them is the same, the gender of the parents does not matter, a child who has no other biological parent recorded leaves it open whether the two share that parent as well, so the link stays unknown
function areOtherParentsDistinct(firstParentIds, secondParentIds) {
	return firstParentIds.some((firstParentId) => secondParentIds.some((secondParentId) => firstParentId != secondParentId))
}

// A parent that was worked out from the sibling link between the person and the other one says nothing about that same link, so it is not counted as a shared parent for those two
function isParentDerivedFromPair(personId, parentId, otherId) {
	let entry = findRelationEntry(persons[personId], `parents`, parentId)
	let variant = entry ? getPreferredRelationVariant(entry) : null

	if(!variant?.isAutoInferred){
		return false
	}

	return (variant.derivedFrom ?? []).some((key) => {
		let parsedKey = parseDerivationKey(key)

		return parsedKey?.role == `siblings` && ((parsedKey.ownerId == personId && parsedKey.targetId == otherId) || (parsedKey.ownerId == otherId && parsedKey.targetId == personId))
	})
}

// Two people who share two biological parents are full siblings, who share only one are half siblings when each of them has another biological parent of their own and those are different people, and are unknown otherwise, and who share no biological parent but share a parent that is a step or non-biological parent for one of them are step siblings
function getExpectedSibling(firstId, secondId, context) {
	let firstParents = context.parentMaps.get(firstId)
	let secondParents = context.parentMaps.get(secondId)
	let sharedIds = [...firstParents.keys()].filter((parentId) => secondParents.has(parentId) && !isParentDerivedFromPair(firstId, parentId, secondId) && !isParentDerivedFromPair(secondId, parentId, firstId))

	if(sharedIds.length == 0){
		return null
	}

	let sharedBiologicalIds = sharedIds.filter((parentId) => firstParents.get(parentId) == `biological` && secondParents.get(parentId) == `biological`)
	let subtype = `step`

	if(sharedBiologicalIds.length >= 2){
		subtype = `biological`
	} else if(sharedBiologicalIds.length == 1){
		let firstOtherIds = [...firstParents].filter(([parentId, parentSubtype]) => parentSubtype == `biological` && parentId != sharedBiologicalIds[0]).map(([parentId]) => parentId)
		let secondOtherIds = [...secondParents].filter(([parentId, parentSubtype]) => parentSubtype == `biological` && parentId != sharedBiologicalIds[0]).map(([parentId]) => parentId)

		subtype = areOtherParentsDistinct(firstOtherIds, secondOtherIds) ? `half` : `unknown`
	}

	let namedParentId = sharedBiologicalIds[0] ?? sharedIds[0]

	return {
		subtype : subtype,
		inferenceId : `siblings:${firstId}:${secondId}:${subtype}`,
		derivedFrom : sharedIds.flatMap((parentId) => [buildDerivationKey(`parents`, firstId, parentId, firstParents.get(parentId)), buildDerivationKey(`parents`, secondId, parentId, secondParents.get(parentId))]),
		note : `Shared parent: ${getNameLabel(persons[namedParentId])} (computationally inferred \u2014 verify manually)`
	}
}

// What the page wants on one list is a map from the target to the kinds of link wanted for them, one for each kind, the first one found for a kind is the one kept
function addWantedLink(wantedLinks, targetId, wantedLink) {
	if(!wantedLinks.has(targetId)){
		wantedLinks.set(targetId, new Map())
	}

	if(!wantedLinks.get(targetId).has(wantedLink.subtype)){
		wantedLinks.get(targetId).set(wantedLink.subtype, wantedLink)
	}
}

// Who the page wants on the sibling list of a person, first the people who share an active parent with them, then rule A, if two people are both active biological siblings of a third, they are biological siblings of each other
function getDesiredSiblings(personId, context) {
	let wantedLinks = new Map()

	for(let parentId of context.parentMaps.get(personId)?.keys() ?? []){
		for(let candidateId of context.childrenByParent.get(parentId) ?? []){
			if(candidateId == personId || wantedLinks.has(candidateId)){
				continue
			}

			let expectedSibling = getExpectedSibling(personId, candidateId, context)

			if(expectedSibling){
				addWantedLink(wantedLinks, candidateId, expectedSibling)
			}
		}
	}

	for(let entry of persons[personId]?.relations?.siblings ?? []){
		let middleId = entry.personId

		if(middleId == null || !isActiveLink(`siblings`, middleId, personId, `biological`)){
			continue
		}

		for(let otherId of getActiveBiologicalIds(`siblings`, middleId)){
			if(otherId == personId){
				continue
			}

			addWantedLink(wantedLinks, otherId, {
				subtype : `biological`,
				inferenceId : `siblings:${personId}:${otherId}:biological`,
				derivedFrom : [buildDerivationKey(`siblings`, middleId, personId, `biological`), buildDerivationKey(`siblings`, middleId, otherId, `biological`)],
				note : `Both are biological siblings of ${getNameLabel(persons[middleId])} (computationally inferred \u2014 verify manually)`
			})
		}
	}

	return wantedLinks
}

// Rule B, if a person is an active biological sibling of another, who has an active biological parent, that parent is an active biological parent of the person as well
function getDesiredParents(personId) {
	let wantedLinks = new Map()

	for(let entry of persons[personId]?.relations?.siblings ?? []){
		let middleId = entry.personId

		if(middleId == null || !isActiveLink(`siblings`, middleId, personId, `biological`)){
			continue
		}

		for(let parentId of getActiveBiologicalIds(`parents`, middleId)){
			if(parentId == personId){
				continue
			}

			addWantedLink(wantedLinks, parentId, {
				subtype : `biological`,
				inferenceId : `parents:${personId}:${parentId}:biological`,
				derivedFrom : [buildDerivationKey(`siblings`, middleId, personId, `biological`), buildDerivationKey(`parents`, middleId, parentId, `biological`)],
				note : `Biological parent of biological sibling ${getNameLabel(persons[middleId])} (computationally inferred \u2014 verify manually)`
			})
		}
	}

	// Rule D, the partner of an active biological parent of a person is a step parent of that person, a pair who are married or partners count, a pair who have separated or whose kind is not known do not, and neither does a partner who already has an active biological or non-biological link with the person
	for(let birthParentId of getActiveBiologicalIds(`parents`, personId)){
		for(let partnerEntry of persons[birthParentId]?.relations?.partners ?? []){
			let partnerId = partnerEntry.personId

			if(partnerId == null || partnerId == personId || !persons[partnerId] || hasActiveParentalLink(partnerId, personId)){
				continue
			}

			let partnerSubtype = getActivePartnerSubtype(partnerId, birthParentId)

			if(!partnerSubtype){
				continue
			}

			addWantedLink(wantedLinks, partnerId, {
				subtype : `step`,
				inferenceId : `parents:${personId}:${partnerId}:step`,
				derivedFrom : [buildDerivationKey(`partners`, partnerId, birthParentId, partnerSubtype), buildDerivationKey(`parents`, personId, birthParentId, `biological`)],
				note : `Partner of biological parent ${getNameLabel(persons[birthParentId])} (computationally inferred \u2014 verify manually)`
			})
		}
	}

	return wantedLinks
}

// The other side of rule B, a parent has as a child everyone who is an active biological sibling of one of their active biological children
function getDesiredChildren(personId) {
	let wantedLinks = new Map()

	for(let entry of persons[personId]?.relations?.children ?? []){
		let middleId = entry.personId

		if(middleId == null || !isActiveLink(`parents`, middleId, personId, `biological`)){
			continue
		}

		for(let siblingId of getActiveBiologicalIds(`siblings`, middleId)){
			if(siblingId == personId){
				continue
			}

			addWantedLink(wantedLinks, siblingId, {
				subtype : `biological`,
				inferenceId : `children:${personId}:${siblingId}:biological`,
				derivedFrom : [buildDerivationKey(`siblings`, middleId, siblingId, `biological`), buildDerivationKey(`parents`, middleId, personId, `biological`)],
				note : `Biological parent of biological sibling ${getNameLabel(persons[middleId])} (computationally inferred \u2014 verify manually)`
			})
		}
	}

	// The other side of rule D, the active biological children of an active partner are step children of the person, with the same exceptions
	for(let partnerEntry of persons[personId]?.relations?.partners ?? []){
		let partnerId = partnerEntry.personId
		let partnerSubtype = partnerId == null ? null : getActivePartnerSubtype(personId, partnerId)

		if(!partnerSubtype){
			continue
		}

		for(let childEntry of persons[partnerId]?.relations?.children ?? []){
			let childId = childEntry.personId

			if(childId == null || childId == personId || !persons[childId] || !isActiveLink(`parents`, childId, partnerId, `biological`) || hasActiveParentalLink(personId, childId)){
				continue
			}

			addWantedLink(wantedLinks, childId, {
				subtype : `step`,
				inferenceId : `children:${personId}:${childId}:step`,
				derivedFrom : [buildDerivationKey(`partners`, personId, partnerId, partnerSubtype), buildDerivationKey(`parents`, childId, partnerId, `biological`)],
				note : `Partner of biological parent ${getNameLabel(persons[partnerId])} (computationally inferred \u2014 verify manually)`
			})
		}
	}

	return wantedLinks
}

// Rule C, two different people who are both active biological parents of the same child are partners, the kind of link is not known because nothing says whether they are married, the link is the same from both sides because the rule is the same for both
function getDesiredPartners(personId, context) {
	let wantedLinks = new Map()

	for(let childId of context.childrenByParent.get(personId) ?? []){
		if(context.parentMaps.get(childId)?.get(personId) != `biological`){
			continue
		}

		for(let [otherParentId, otherSubtype] of context.parentMaps.get(childId)){
			if(otherParentId == personId || otherSubtype != `biological`){
				continue
			}

			addWantedLink(wantedLinks, otherParentId, {
				subtype : `unknown`,
				inferenceId : `partners:${personId}:${otherParentId}:unknown`,
				derivedFrom : [buildDerivationKey(`parents`, childId, personId, `biological`), buildDerivationKey(`parents`, childId, otherParentId, `biological`)],
				note : `Co-parent of ${getNameLabel(persons[childId])} (computationally inferred \u2014 verify manually)`
			})
		}
	}

	return wantedLinks
}

// Whether a person already has an active biological or non-biological link with a child, from either side, such a person is a parent in their own right and is never worked out to be a step parent
function hasActiveParentalLink(parentId, childId) {
	return [`biological`, `non-biological`].some((subtype) => isActiveLink(`parents`, childId, parentId, subtype) || isActiveLink(`children`, parentId, childId, subtype))
}

// The kind of an active partner link of a person that makes the partner count for step families, which is married or partner, a link that has separated or whose kind is not known gives null, and so does a link that is not active
function getActivePartnerSubtype(ownerId, partnerId) {
	let entry = persons[ownerId] ? findRelationEntry(persons[ownerId], `partners`, partnerId) : null
	let variant = entry ? getPreferredRelationVariant(entry) : null

	if(!variant || ![`married`, `partner`].includes(variant.subtype) || !isActiveLink(`partners`, ownerId, partnerId, variant.subtype)){
		return null
	}

	return variant.subtype
}

// The kinds of link wanted for one person, a definitive kind, which is biological, half, step or non-biological, wins over unknown, so an unknown one is never wanted next to a definitive one, and a person with nothing wanted gets an empty map
function getDefinitiveWantedLinks(wantedBySubtype) {
	let wantedLinks = new Map(wantedBySubtype ?? [])

	if([...wantedLinks.keys()].some((subtype) => subtype != `unknown`)){
		wantedLinks.delete(`unknown`)
	}

	return wantedLinks
}

// Brings the inferred sources on one list of a person in line with what the page wants, a source that is still wanted is kept and updated, a source that is not wanted any more is removed when it is not the starred one and flagged as questioned when it is, so the user decides what happens to a source they chose, a source that is wanted and missing is added, an entry for a person who is already linked under another role is not made, a typed source that disagrees with every kind of link wanted for that person is flagged as a conflict, a typed source with the same kind of link as one that is wanted carries what was worked out instead of getting a second source next to it, any standalone inferred source of that kind is dropped, and the typed source loses what it carried when it no longer holds, a person whose link the user removed is not wanted at all, so the inferred sources they still have are taken away and none are added, and the answer is whether anything changed
function reconcileRoleList(person, role, wantedLinks) {
	let hasChanged = false

	wantedLinks = new Map([...wantedLinks].filter(([targetId]) => !isInferenceBlocked(person, role, targetId)))

	for(let entry of [...(person.relations?.[role] ?? [])]){
		if(entry.personId == null){
			continue
		}

		let isBlocked = isInferenceBlocked(person, role, entry.personId)
		let manualCarriers = new Map()

		for(let variant of entry.variants){
			if(!variant.isAutoInferred && (!manualCarriers.has(variant.subtype) || (variant.isConfirmed === true && manualCarriers.get(variant.subtype).isConfirmed !== true))){
				manualCarriers.set(variant.subtype, variant)
			}
		}

		let wantedBySubtype = getDefinitiveWantedLinks(wantedLinks.get(entry.personId))
		let hasManualDefinitive = role == `partners` && entry.variants.some((variant) => !variant.isAutoInferred && variant.subtype != `unknown`)

		if(hasManualDefinitive){
			wantedBySubtype.delete(`unknown`)
		}

		let knownWantedSubtypes = [...wantedBySubtype.keys()].filter((subtype) => subtype != `unknown`)
		let hasDefinitiveWanted = knownWantedSubtypes.length > 0
		let preferredVariant = entry.variants[entry.preferredVariantIndex]
		let keptVariants = []
		let matchedSubtypes = new Set()

		for(let variant of entry.variants){
			if(!variant.isAutoInferred){
				let isConflicting = variant.subtype != `unknown` && knownWantedSubtypes.length > 0 && !knownWantedSubtypes.includes(variant.subtype)

				if(isConflicting != Boolean(variant.hasConflict)){
					hasChanged = true

					if(isConflicting){
						variant.hasConflict = true
					} else {
						delete variant.hasConflict
					}
				}

				let wantedForVariant = wantedBySubtype.get(variant.subtype)

				if(wantedForVariant && manualCarriers.get(variant.subtype) === variant){
					if(variant.isConfirmed !== true && (variant.hasInference !== true || variant.isQuestioned || variant.inferenceId != wantedForVariant.inferenceId || variant.inferenceNote != wantedForVariant.note || JSON.stringify(variant.derivedFrom) != JSON.stringify(wantedForVariant.derivedFrom))){
						hasChanged = true

						variant.hasInference = true
						variant.inferenceId = wantedForVariant.inferenceId
						variant.derivedFrom = wantedForVariant.derivedFrom
						variant.inferenceNote = wantedForVariant.note
						variant.isQuestioned = false
					}

					matchedSubtypes.add(variant.subtype)
				} else if(variant.hasInference === true || variant.inferenceNote != null || variant.inferenceId != null || variant.derivedFrom != null || variant.isQuestioned === true){
					hasChanged = true

					delete variant.hasInference
					delete variant.inferenceId
					delete variant.derivedFrom
					delete variant.inferenceNote
					delete variant.isQuestioned
				}

				keptVariants.push(variant)

				continue
			}

			if(isBlocked){
				hasChanged = true

				continue
			}

			if(hasManualDefinitive && variant.subtype == `unknown`){
				hasChanged = true

				continue
			}

			if(manualCarriers.has(variant.subtype) && wantedBySubtype.has(variant.subtype)){
				hasChanged = true

				continue
			}

			if(variant.subtype == `unknown` && hasDefinitiveWanted){
				hasChanged = true

				continue
			}

			let wanted = wantedBySubtype.get(variant.subtype)

			if(wanted && !matchedSubtypes.has(variant.subtype)){
				if(variant.isQuestioned || variant.inferenceId != wanted.inferenceId || variant.note != wanted.note || JSON.stringify(variant.derivedFrom) != JSON.stringify(wanted.derivedFrom)){
					hasChanged = true

					variant.isQuestioned = false
					variant.inferenceId = wanted.inferenceId
					variant.note = wanted.note
					variant.derivedFrom = wanted.derivedFrom
				}

				matchedSubtypes.add(variant.subtype)
				keptVariants.push(variant)

				continue
			}

			if(variant === preferredVariant){
				if(!variant.isQuestioned){
					hasChanged = true

					variant.isQuestioned = true
				}

				keptVariants.push(variant)
			} else {
				hasChanged = true
			}
		}

		for(let [subtype, wanted] of wantedBySubtype){
			if(matchedSubtypes.has(subtype)){
				continue
			}

			hasChanged = true

			keptVariants.push({
				subtype : subtype,
				links : [],
				note : wanted.note,
				isAutoInferred : true,
				inferenceId : wanted.inferenceId,
				derivedFrom : wanted.derivedFrom,
				isQuestioned : false
			})
		}

		entry.variants = keptVariants
		if(keptVariants.includes(preferredVariant)){
			entry.preferredVariantIndex = keptVariants.indexOf(preferredVariant)
		} else if(preferredVariant?.isAutoInferred && manualCarriers.has(preferredVariant.subtype) && keptVariants.includes(manualCarriers.get(preferredVariant.subtype))){
			entry.preferredVariantIndex = keptVariants.indexOf(manualCarriers.get(preferredVariant.subtype))
		} else {
			entry.preferredVariantIndex = Math.max(keptVariants.findIndex((variant) => variant.isAutoInferred && variant.subtype != `unknown`), 0)
		}

		if(keptVariants.length == 0){
			person.relations[role] = person.relations[role].filter((listEntry) => listEntry !== entry)
		}
	}

	for(let [targetId, allWantedBySubtype] of wantedLinks){
		let wantedBySubtype = getDefinitiveWantedLinks(allWantedBySubtype)

		if(!persons[targetId] || getLinkedRole(person, targetId)){
			continue
		}

		hasChanged = true

		ensureRelations(person)[role].push({
			personId : targetId,
			variants : [...wantedBySubtype.values()].map((wanted) => ({
				subtype : wanted.subtype,
				links : [],
				note : wanted.note,
				isAutoInferred : true,
				inferenceId : wanted.inferenceId,
				derivedFrom : wanted.derivedFrom,
				isQuestioned : false
			})),
			preferredVariantIndex : 0
		})
	}

	return hasChanged
}

// All three lists of a person are brought in line with their parents and their siblings, the parents and the children are only ever worked out from biological siblings
function reconcileRelations(personId, context) {
	let person = persons[personId]

	if(!person){
		return false
	}

	let wantedByRole = {
		parents : getDesiredParents(personId),
		siblings : getDesiredSiblings(personId, context),
		partners : getDesiredPartners(personId, context),
		children : getDesiredChildren(personId)
	}
	let hasChanged = false

	for(let role of relationRoles){
		if(reconcileRoleList(person, role, wantedByRole[role])){
			hasChanged = true
		}
	}

	cleanupRelations(person)

	return hasChanged
}

// Whoever can be affected when the relations of a person change, everyone they are linked to, the people they share a parent with, and for each of their siblings that sibling's own siblings and parents, because rule A reaches the siblings of siblings and rule B reaches the parents of siblings
function getRelationNeighbours(personId, context) {
	let neighbourIds = new Set()

	for(let role of relationRoles){
		for(let entry of persons[personId]?.relations?.[role] ?? []){
			if(entry.personId != null){
				neighbourIds.add(entry.personId)
			}
		}
	}

	for(let parentId of context.parentMaps.get(personId)?.keys() ?? []){
		for(let childId of context.childrenByParent.get(parentId) ?? []){
			neighbourIds.add(childId)
		}
	}

	for(let entry of persons[personId]?.relations?.siblings ?? []){
		for(let siblingEntry of persons[entry.personId]?.relations?.siblings ?? []){
			if(siblingEntry.personId != null){
				neighbourIds.add(siblingEntry.personId)
			}
		}

		for(let parentEntry of persons[entry.personId]?.relations?.parents ?? []){
			if(parentEntry.personId != null){
				neighbourIds.add(parentEntry.personId)
			}
		}
	}

	for(let entry of persons[personId]?.relations?.partners ?? []){
		for(let childEntry of persons[entry.personId]?.relations?.children ?? []){
			if(childEntry.personId != null){
				neighbourIds.add(childEntry.personId)
			}
		}

		for(let parentEntry of persons[entry.personId]?.relations?.parents ?? []){
			if(parentEntry.personId != null){
				neighbourIds.add(parentEntry.personId)
			}
		}
	}

	for(let entry of persons[personId]?.relations?.parents ?? []){
		for(let partnerEntry of persons[entry.personId]?.relations?.partners ?? []){
			if(partnerEntry.personId != null){
				neighbourIds.add(partnerEntry.personId)
			}
		}
	}

	for(let childId of context.childrenByParent.get(personId) ?? []){
		neighbourIds.add(childId)

		for(let childParentId of context.parentMaps.get(childId)?.keys() ?? []){
			for(let siblingId of context.childrenByParent.get(childParentId) ?? []){
				neighbourIds.add(siblingId)
			}
		}
	}

	neighbourIds.delete(personId)

	return [...neighbourIds].filter((neighbourId) => persons[neighbourId])
}

// Works from the person outwards, a person whose relations changed is looked at again and sends everyone around them to be looked at, the context is built again after each change because what a person gained can be what the next person is worked out from, so a chain of siblings and parents is followed to the end in one run, the run stops when a pass changes nothing, no one is looked at more than a few times so a loop that never settles cannot freeze the page, the answer is whether anything changed anywhere, so the caller knows to save
function runRelationInference(startPersonId) {
	startPersonId = Number(startPersonId)

	if(!persons[startPersonId]){
		return false
	}

	let context = buildInferenceContext()
	let queue = [startPersonId, ...getRelationNeighbours(startPersonId, context)]
	let lookCounts = new Map()
	let hasChanged = false

	while(queue.length > 0){
		let personId = queue.shift()
		let lookCount = (lookCounts.get(personId) ?? 0) + 1

		lookCounts.set(personId, lookCount)

		if(lookCount > 5){
			continue
		}

		if(reconcileRelations(personId, context)){
			hasChanged = true
			context = buildInferenceContext()

			for(let neighbourId of [personId, ...getRelationNeighbours(personId, context)]){
				if(!queue.includes(neighbourId)){
					queue.push(neighbourId)
				}
			}
		}
	}

	return hasChanged
}

// A word that depends on the gender of the person it is about, a person with no gender, or a non-binary one, gets the neutral word
function pickGenderedWord(genderValue, femaleWord, maleWord, neutralWord) {
	if(genderValue == `female`){
		return femaleWord
	}

	return genderValue == `male` ? maleWord : neutralWord
}

function lowercaseFirst(text) {
	return `${text.charAt(0).toLowerCase()}${text.slice(1)}`
}

function uppercaseFirst(text) {
	return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

// Mother, grandmother, great-grandmother, and from four generations up a number of times great, such as 2× great-grandmother
function getAncestorLabel(generations, genderValue) {
	let baseWord = pickGenderedWord(genderValue, `mother`, `father`, `parent`)
	let grandWord = pickGenderedWord(genderValue, `grandmother`, `grandfather`, `grandparent`)

	if(generations == 1){
		return uppercaseFirst(baseWord)
	}

	if(generations == 2){
		return uppercaseFirst(grandWord)
	}

	return generations == 3 ? `Great-${grandWord}` : `${generations - 2}\u00d7 great-${grandWord}`
}

function getDescendantLabel(generations, genderValue) {
	let baseWord = pickGenderedWord(genderValue, `daughter`, `son`, `child`)
	let grandWord = pickGenderedWord(genderValue, `granddaughter`, `grandson`, `grandchild`)

	if(generations == 1){
		return uppercaseFirst(baseWord)
	}

	if(generations == 2){
		return uppercaseFirst(grandWord)
	}

	return generations == 3 ? `Great-${grandWord}` : `${generations - 2}\u00d7 great-${grandWord}`
}

function getSiblingKinshipLabel(genderValue) {
	return uppercaseFirst(pickGenderedWord(genderValue, `sister`, `brother`, `sibling`))
}

// A sibling of an ancestor, the person is on a branch that left the line of the ancestors one generation below the shared one
function getAuntUncleLabel(up, genderValue) {
	if(up == 2){
		return pickGenderedWord(genderValue, `Aunt`, `Uncle`, `Parent\u2019s sibling`)
	}

	if(up == 3){
		return pickGenderedWord(genderValue, `Great-aunt`, `Great-uncle`, `Grandparent\u2019s sibling`)
	}

	return pickGenderedWord(genderValue, `${up - 2}\u00d7 great-aunt`, `${up - 2}\u00d7 great-uncle`, `Ancestor\u2019s sibling`)
}

// A descendant of a sibling
function getNieceNephewLabel(down, genderValue) {
	if(down == 2){
		return pickGenderedWord(genderValue, `Niece`, `Nephew`, `Sibling\u2019s child`)
	}

	if(down == 3){
		return pickGenderedWord(genderValue, `Great-niece`, `Great-nephew`, `Sibling\u2019s grandchild`)
	}

	return pickGenderedWord(genderValue, `${down - 2}\u00d7 great-niece`, `${down - 2}\u00d7 great-nephew`, `Sibling\u2019s descendant`)
}

// The degree of a cousin is how far both are from the shared ancestor, less one, and the difference between the two distances is how many times removed
function getCousinLabel(up, down) {
	let removal = Math.abs(up - down)
	let removalText = removal == 0 ? `` : removal == 1 ? ` once removed` : removal == 2 ? ` twice removed` : ` ${removal}\u00d7 removed`

	return `${getOrdinal(Math.min(up, down) - 1)} cousin${removalText}`
}

// A step link in the path makes the word a step word, a half sibling link makes a sibling a half sibling, and a non-biological link is added at the end
function applyKinshipQualifiers(label, steps, isSiblingLabel) {
	let qualifiedLabel = label

	if(steps.some((step) => step.subtype == `step`)){
		qualifiedLabel = `Step-${lowercaseFirst(qualifiedLabel)}`
	} else if(isSiblingLabel && steps.some((step) => step.subtype == `half`)){
		qualifiedLabel = `Half-${lowercaseFirst(qualifiedLabel)}`
	}

	return steps.some((step) => step.subtype == `non-biological`) ? `${qualifiedLabel} (non-biological)` : qualifiedLabel
}

// The shortest way from one person to another along active links, a link up is a parent, a link down is a child and a link across is a sibling, a way only climbs, then crosses to a sibling at most once, then only descends, so it never turns down and then climbs again through someone's other parent or partner, which is kept by following the person together with whether the way has turned down yet, a link up is only taken before the turn, a link across is only taken before the turn and is the turn, and a link down is always taken and is the turn, every step costs the same, a link that is not biological costs a little more, so when two ways are equally short the biological one is taken, the answer is the steps with the id of the person each one reaches, or null when there is no way, a way may also start with one partner link, before the blood part, and end with one partner link, after the blood part, but never cross a partner link in the middle, which is kept by following the stage of the way instead of only whether it has turned down, and a way that is only one partner link is a partner link
function findKinshipPath(startId, targetId) {
	let startKey = `${startId}:start`
	let distances = new Map([[startKey, 0]])
	let previousSteps = new Map()
	let visitedKeys = new Set()
	let kinds = {
		parents : `up`,
		siblings : `across`,
		partners : `partner`,
		children : `down`
	}
	let reachedKey = null

	while(true){
		let currentKey = null

		for(let [stateKey, distance] of distances){
			if(!visitedKeys.has(stateKey) && (currentKey === null || distance < distances.get(currentKey))){
				currentKey = stateKey
			}
		}

		if(currentKey === null){
			return null
		}

		let [currentIdText, currentStage] = currentKey.split(`:`)
		let currentId = Number(currentIdText)

		if(currentId === targetId){
			reachedKey = currentKey

			break
		}

		visitedKeys.add(currentKey)

		for(let role of relationRoles){
			let kind = kinds[role]
			let nextStage = getNextKinshipStage(currentStage, kind)

			if(!nextStage){
				continue
			}

			for(let entry of persons[currentId]?.relations?.[role] ?? []){
				let variant = getPreferredRelationVariant(entry)

				if(entry.personId == null || !persons[entry.personId] || !variant || !isActiveLink(role, currentId, entry.personId, variant.subtype)){
					continue
				}

				let nextKey = `${entry.personId}:${nextStage}`
				let distance = distances.get(currentKey) + 1000 + (variant.subtype == `biological` ? 0 : 1)

				if(!distances.has(nextKey) || distance < distances.get(nextKey)){
					distances.set(nextKey, distance)
					previousSteps.set(nextKey, {
						fromKey : currentKey,
						kind : kind,
						isPartnerStart : kind == `partner` && currentStage == `start`,
						subtype : variant.subtype,
						toId : entry.personId
					})
				}
			}
		}
	}

	let steps = []

	for(let stateKey = reachedKey; stateKey !== startKey; stateKey = previousSteps.get(stateKey).fromKey){
		steps.unshift(previousSteps.get(stateKey))
	}

	return steps
}

// Every way that findKinshipPath answers only climbs, then may cross to a sibling, then only descends, so it is one relationship, counted in generations up and down from the shared ancestor, a crossing counts as one generation up and one down, and the words come from the number of generations and the gender of the person at the end
function describeBloodKinshipSteps(steps) {
	let hasCrossing = steps.some((step) => step.kind == `across`)
	let up = steps.filter((step) => step.kind == `up`).length + (hasCrossing ? 1 : 0)
	let down = steps.filter((step) => step.kind == `down`).length + (hasCrossing ? 1 : 0)
	let genderValue = getPreferredGender(persons[steps.at(-1).toId])?.value ?? `unknown`
	let label = ``

	if(down == 0){
		label = getAncestorLabel(up, genderValue)
	} else if(up == 0){
		label = getDescendantLabel(down, genderValue)
	} else if(up == 1 && down == 1){
		label = getSiblingKinshipLabel(genderValue)
	} else if(down == 1){
		label = getAuntUncleLabel(up, genderValue)
	} else if(up == 1){
		label = getNieceNephewLabel(down, genderValue)
	} else {
		label = getCousinLabel(up, down)
	}

	return applyKinshipQualifiers(label, steps, up == 1 && down == 1)
}

// Where a way is after one more edge, a way starts at start, an edge to a partner at the start gives first, which is before the blood part, up keeps climbing, across and down turn, and an edge to a partner is only taken after the blood part, which gives end and nothing can follow, a way is never allowed to take a partner edge from first, because that would be two partner edges with no blood relationship between them, the answer is null when the edge is not allowed
function getNextKinshipStage(stage, kind) {
	if(stage == `end`){
		return null
	}

	if(kind == `partner`){
		if(stage == `start`){
			return `first`
		}

		return stage == `climb` || stage == `turned` ? `end` : null
	}

	if(kind == `up`){
		return stage == `turned` ? null : `climb`
	}

	if(kind == `across`){
		return stage == `turned` ? null : `turned`
	}

	return `turned`
}

// A married pair are spouses, a pair who have separated are ex-partners, and every other pair, including one whose kind of link is not known, are partners
function getPartnerKinshipWord(subtype) {
	if(subtype == `married`){
		return `Spouse`
	}

	return subtype == `separated` ? `Ex-partner` : `Partner`
}

// A way of one partner edge is just the word for it, any other way is described as the blood part, as before, with the partner word of the start in front and the partner word of the end behind, joined with possessives, such as Partner\u2019s grandfather, Grandfather\u2019s partner, Son\u2019s spouse and Partner\u2019s cousin
function describeKinshipSteps(steps) {
	if(steps.length == 1 && steps[0].kind == `partner`){
		return getPartnerKinshipWord(steps[0].subtype)
	}

	let startStep = steps[0].kind == `partner` ? steps[0] : null
	let endStep = steps.at(-1).kind == `partner` ? steps.at(-1) : null
	let bloodSteps = steps.filter((step) => step.kind != `partner`)
	let parts = [describeBloodKinshipSteps(bloodSteps)]

	if(startStep){
		parts.unshift(getPartnerKinshipWord(startStep.subtype))
	}

	if(endStep){
		parts.push(getPartnerKinshipWord(endStep.subtype))
	}

	return parts.map((part, index) => index == 0 ? part : lowercaseFirst(part)).join(`\u2019s `)
}

// How a person is related to the person on screen, for the search results, found along the shortest path of active links whatever the number of generations, a person who is not related in any way that is recorded is just a Person
function getKinshipLabel(targetId) {
	let activePersonId = activeHistory.at(-1)

	if(activePersonId == null || !persons[Number(targetId)]){
		return `Person`
	}

	if(Number(targetId) === Number(activePersonId)){
		return `Active person`
	}

	let steps = findKinshipPath(Number(activePersonId), Number(targetId))

	return steps && steps.length > 0 ? describeKinshipSteps(steps) : `Person`
}

// A person has a path to open in the search results when someone is on screen, the result is somebody else, and findKinshipPath finds a way of at least one step between them
function hasKinshipPath(targetId) {
	let activeId = activeHistory.at(-1)

	if(activeId == null || !persons[activeId] || !persons[Number(targetId)] || Number(targetId) === Number(activeId)){
		return false
	}

	let steps = findKinshipPath(Number(activeId), Number(targetId))

	return Boolean(steps && steps.length > 0)
}

// One step is described on its own, as the word for the person it reaches and the kind of link, the word is worked out from a copy of the step with a plain subtype, because describeKinshipSteps would otherwise put the kind in the word as well, such as Step-daughter and Half-sister, and Spouse for Partner, and the real kind is written after it, such as Daughter \u00b7 Step
function getKinshipStepDescription(step) {
	let plainStep = {
		...step,
		subtype : step.kind == `partner` ? `partner` : `biological`
	}

	return `${describeKinshipSteps([plainStep])} \u00b7 ${relationSubtypeLabels[step.subtype] ?? relationSubtypeLabels.unknown}`
}

// One step of the path of the kinship dialog
function buildKinshipStepHtml(personId, description) {
	let genderValue = getPreferredGender(persons[personId])?.value ?? `unknown`

	return `<div class="step" onclick="closeKinshipDialog(); viewPerson(${personId})"><div class="badge ${escapeHtml(genderValue)}"></div><div class="info"><div class="name">${escapeHtml(getNameLabel(persons[personId]))}${buildPersonCueHtml(persons[personId])}</div><div class="meta">${escapeHtml(description)}</div></div></div>`
}

// Shows the shortest path from the person on screen to the target, the person on screen first and then everyone the path reaches, with an arrow between the rows, nothing opens when there is no path
function openKinshipDialog(targetId) {
	let activeId = activeHistory.at(-1)

	targetId = Number(targetId)

	if(activeId == null || !persons[activeId] || !persons[targetId]){
		return
	}

	let steps = findKinshipPath(Number(activeId), targetId)

	if(!steps || steps.length == 0){
		return
	}

	document.getElementById(`kinshipTitle`).textContent = getKinshipLabel(targetId)
	document.getElementById(`kinshipSummary`).innerHTML = `<div class="fine">${escapeHtml(getNameLabel(persons[activeId]))} \u2192 ${escapeHtml(getNameLabel(persons[targetId]))}</div>`
	document.getElementById(`kinshipChain`).innerHTML = [
		buildKinshipStepHtml(activeId, `Active person`),
		...steps.map((step) => buildKinshipStepHtml(step.toId, getKinshipStepDescription(step)))
	].join(`<div class="arrow">\u2193</div>`)

	if(!document.getElementById(`kinshipDialog`).open){
		document.getElementById(`kinshipDialog`).showModal()
	}
}

function closeKinshipDialog() {
	document.getElementById(`kinshipDialog`).close()
}

// Oldest first, by the starred birth date, the parts that are not known sort after the ones that are, so a year only comes before a full date of the same year, and a person written down as plain text has no birth to go by so they come after everyone who has a page
function getRelationSortKey(entry) {
	if(entry.personId == null){
		return [1, 9999, 13, 32]
	}

	let birth = getPreferredDate(persons[entry.personId], `birth`)

	return [0, birth?.year ?? 9999, birth?.month ?? 13, birth?.day ?? 32]
}

function compareRelationKeys(firstKey, secondKey) {
	for(let index = 0; index < firstKey.length; index++){
		if(firstKey[index] != secondKey[index]){
			return firstKey[index] - secondKey[index]
		}
	}

	return 0
}

function sortRelationEntries(entries) {
	return [...entries].sort((firstEntry, secondEntry) => compareRelationKeys(getRelationSortKey(firstEntry), getRelationSortKey(secondEntry)))
}

// An entry of a person who no longer exists is not drawn
function isRenderableRelationEntry(entry) {
	return entry.personId == null ? typeof entry.text == `string` : Boolean(persons[entry.personId])
}

// One relative in a list, the badge is a circle tinted by the gender with a silhouette that matches the role, a person only written down as text has a dashed circle, the name of a person with a page opens their page, the small mark after the name says the link disagrees with the parents entered with an exclamation mark or has been worked out from parents that changed with a question mark, the line underneath is the birth year and the kind of link, or only the kind of link when the year is not known, or Plain text and the kind of link, and a relative written as plain text has a button that makes a page for them
function buildRelationEntryHtml(ownerId, role, entry) {
	let isPlainText = entry.personId == null
	let person = isPlainText ? null : persons[entry.personId]
	let preferredGenderValue = person ? getPreferredGender(person)?.value : null
	let genderValue = genderOptions.some((option) => option.value === preferredGenderValue) ? preferredGenderValue : `unknown`
	let variant = getPreferredRelationVariant(entry)
	let hasConflict = entry.variants.some((entryVariant) => entryVariant.hasConflict)
	let isQuestioned = entry.variants.some((entryVariant) => entryVariant.isQuestioned)
	let metaText = [isPlainText ? `Plain text` : ``, variant ? relationSubtypeLabels[variant.subtype] ?? `` : ``, role == `partners` && variant ? getPartnerYearsText(variant) : ``].filter((part) => part !== ``).join(` \u00b7 `)
	let warningHtml = `${hasConflict ? `<span class="warning" title="This kind of link disagrees with the parents entered">!</span>` : ``}${isQuestioned ? `<span class="warning" title="The parents this was worked out from have changed">?</span>` : ``}`

	return `<div class="entry"><div class="badge ${role} ${genderValue}${isPlainText ? ` plain` : ``}"></div><div class="info"><div class="name${isPlainText ? `` : ` linked`}"${isPlainText ? `` : ` onclick="viewPerson(${entry.personId})"`}><span class="text">${escapeHtml(getRelationEntryLabel(entry))}</span>${warningHtml}${isPlainText ? `<span class="promote" onclick="promoteTextRelation(${ownerId}, ${escapeHtml(JSON.stringify(role))}, ${escapeHtml(JSON.stringify(entry.text))})">create profile</span>` : ``}</div><div class="meta">${escapeHtml(metaText)}</div></div></div>`
}

// The children of a person grouped by their other parent, which is worked out from the links that are already there, the blood parents of each child, a step, adoptive or foster parent never counts, and a link that is questioned or taken away does not either, the other parent of a child is matched with the partners of the person, typed ones and ones worked out from a shared child, and a child whose other parent is a known person who is not a partner goes in a group of that person, and a child with no other parent on record goes last, nothing is guessed, a group is { kind, otherId, partner, childIds }, kind is partner, other or none, the groups of partners are in the order of the dates they got together, and where that is not recorded by the birth of the first child, and then by the birth of the partner, the groups are only a layout when there are two partners or more, or when a child has no partner as the other parent, otherwise isGrouped is false and nothing is divided
function getPartnerChildGroups(personId) {
	let person = persons[personId]

	if(!person){
		return {
			groups : [],
			isGrouped : false
		}
	}

	let parentMap = buildBloodParentMap()
	let getBirthTime = (id) => {
		let birth = persons[id] ? getPreferredDate(persons[id], `birth`) : null

		return birth?.year == null ? Infinity : getTimelineYear(birth)
	}
	let childIds = new Set()

	for(let entry of person.relations?.children ?? []){
		if(entry.personId != null && persons[Number(entry.personId)]){
			childIds.add(Number(entry.personId))
		}
	}

	for(let [otherKey, other] of Object.entries(persons)){
		if(Number(otherKey) !== personId && (other.relations?.parents ?? []).some((entry) => entry.personId != null && Number(entry.personId) === personId && isConstellationPathEntryActive(entry))){
			childIds.add(Number(otherKey))
		}
	}

	let partners = new Map()

	for(let entry of person.relations?.partners ?? []){
		let partnerId = entry.personId == null ? null : Number(entry.personId)

		if(partnerId === null || !persons[partnerId] || partners.has(partnerId) || !isConstellationPathEntryActive(entry)){
			continue
		}

		let variant = getPreferredRelationVariant(entry)

		partners.set(partnerId, {
			unionTime : variant?.date?.year == null ? null : getTimelineYear(variant.date),
			variant : variant
		})
	}

	let groupsByKey = new Map()
	let ensureGroup = (key, kind, otherId) => {
		if(!groupsByKey.has(key)){
			groupsByKey.set(key, {
				childIds : [],
				kind : kind,
				otherId : otherId,
				partner : kind == `partner` ? partners.get(otherId) : null
			})
		}

		return groupsByKey.get(key)
	}

	for(let partnerId of partners.keys()){
		ensureGroup(`partner:${partnerId}`, `partner`, partnerId)
	}

	for(let childId of childIds){
		let otherIds = [...(parentMap.get(childId) ?? [])].filter((parentId) => parentId !== personId).sort((firstId, secondId) => firstId - secondId)
		let otherId = otherIds.find((parentId) => partners.has(parentId)) ?? otherIds[0] ?? null

		if(otherId === null){
			ensureGroup(`none`, `none`, null).childIds.push(childId)
		} else if(partners.has(otherId)){
			ensureGroup(`partner:${otherId}`, `partner`, otherId).childIds.push(childId)
		} else {
			ensureGroup(`other:${otherId}`, `other`, otherId).childIds.push(childId)
		}
	}

	let groups = [...groupsByKey.values()]

	for(let group of groups){
		group.childIds.sort((firstId, secondId) => getBirthTime(firstId) - getBirthTime(secondId) || firstId - secondId)
	}

	let getGroupTime = (group) => [group.partner?.unionTime, group.childIds.length > 0 ? getBirthTime(group.childIds[0]) : null, group.otherId === null ? null : getBirthTime(group.otherId)].find((time) => time != null && Number.isFinite(time)) ?? Infinity
	let sortGroups = (list) => list.sort((firstGroup, secondGroup) => getGroupTime(firstGroup) - getGroupTime(secondGroup) || (firstGroup.otherId ?? 0) - (secondGroup.otherId ?? 0))
	let partnerGroups = sortGroups(groups.filter((group) => group.kind == `partner`))
	let otherGroups = sortGroups(groups.filter((group) => group.kind == `other` && group.childIds.length > 0))
	let noneGroups = groups.filter((group) => group.kind == `none` && group.childIds.length > 0)
	let hasUngroupedChild = otherGroups.length > 0 || noneGroups.length > 0

	return {
		groups : [...partnerGroups, ...otherGroups, ...noneGroups],
		isGrouped : partnerGroups.length >= 2 || (partnerGroups.length >= 1 && hasUngroupedChild) || otherGroups.length > 0
	}
}

// The label over a group of children, the other parent as the lists write a person, without years, a child with no other parent on record is under a quiet line of its own
function buildCoParentLabelHtml(group) {
	if(group.otherId === null){
		return `<div class="coParent unrecorded">Other parent unrecorded</div>`
	}

	return `<div class="coParent"><span class="with">with</span> <span class="name" onclick="viewPerson(${group.otherId})">${buildNameHtml(getPreferredName(persons[group.otherId]), true)}</span></div>`
}

// The children of the person on screen, drawn as one list as always, or in groups under the other parent when the family has more than one partner or a child with no partner as the other parent, a group is a label and then its entries, in the order of the birth, the entries are the same entries as in the one list, with the same marks, the same sources and the same link to the dialog
function buildChildrenEntriesHtml(personId, entries) {
	let groupInfo = getPartnerChildGroups(personId)
	let buildEntries = (list) => list.map((entry) => buildRelationEntryHtml(personId, `children`, entry)).join(``)

	if(!groupInfo.isGrouped){
		return buildEntries(entries)
	}

	let entryByChildId = new Map(entries.filter((entry) => entry.personId != null).map((entry) => [Number(entry.personId), entry]))
	let plainEntries = entries.filter((entry) => entry.personId == null)
	let sections = groupInfo.groups.map((group) => ({
		group : group,
		entries : group.childIds.map((childId) => entryByChildId.get(childId)).filter((entry) => entry)
	}))
	let noneSection = sections.find((section) => section.group.kind == `none`)

	if(plainEntries.length > 0){
		if(noneSection){
			noneSection.entries.push(...plainEntries)
		} else {
			sections.push({
				group : {
					kind : `none`,
					otherId : null
				},
				entries : plainEntries
			})
		}
	}

	return sections
		.filter((section) => section.entries.length > 0)
		.map((section) => `${buildCoParentLabelHtml(section.group)}${buildEntries(sortRelationEntries(section.entries))}`)
		.join(``)
}

// The relations of the person on screen are drawn as three lists under the header, parents, siblings and children, each with a label that opens the dialog on that role, an empty list is one dash that opens the same dialog, and every list is sorted from the oldest to the youngest
function renderRelations(personId) {
	clearProfileFocus?.()

	let person = persons[personId]

	if(!person){
		clearRelations()

		return
	}

	document.getElementById(`relations`).innerHTML = relationRoles.map((role) => {
		let entries = sortRelationEntries((person.relations?.[role] ?? []).filter(isRenderableRelationEntry))

		return `<div class="role" data-role="${role}"><div class="heading" onclick="openRelationsDialog('${role}')"><span>${relationRoleLabels[role]}</span><span class="action">+ <u>e</u>dit</span></div><div class="entries">${entries.length == 0 ? `<div class="entry empty" onclick="openRelationsDialog('${role}')">\u2013</div>` : role == `children` ? buildChildrenEntriesHtml(personId, entries) : entries.map((entry) => buildRelationEntryHtml(personId, role, entry)).join(``)}</div></div>`
	}).join(``)
}

function clearRelations() {
	document.getElementById(`relations`).innerHTML = ``
}

// Everyone written down as plain text, found by their normalised name, so Zoe and ZOË are the same person here as they are everywhere else
function rebuildPlainTextRelationIndex() {
	plainTextRelationIndex = {}

	for(let [id, person] of Object.entries(persons)){
		for(let role of relationRoles){
			for(let entry of person.relations?.[role] ?? []){
				if(entry.personId == null && typeof entry.text == `string`){
					let key = normalizeNameText(entry.text)

					if(!plainTextRelationIndex[key]){
						plainTextRelationIndex[key] = []
					}

					plainTextRelationIndex[key].push({
						ownerId : Number(id),
						role : role,
						text : entry.text
					})
				}
			}
		}
	}
}

// A plain text entry is turned into the entry of a person with a page, the sources stay the same
function convertTextEntryToPerson(ownerId, role, entry, newPersonId) {
	let list = persons[ownerId].relations[role]

	list[list.indexOf(entry)] = {
		personId : newPersonId,
		variants : entry.variants,
		preferredVariantIndex : entry.preferredVariantIndex
	}
}

// Makes a page for someone who was only written down, the name is split at the last space into a first and a last name, the entry that was clicked becomes a link to the new page, and every other entry anywhere with the same name is offered one at a time, because a name is not always the same person, only an answer of OK links it, and then the two sides are mirrored, what can be worked out is worked out, and the page is drawn again
function promoteTextRelation(ownerId, role, text) {
	if(!isEditMode){
		return
	}

	let owner = persons[ownerId]
	let entry = owner?.relations?.[role]?.find((relationEntry) => relationEntry.personId == null && relationEntry.text === text)

	if(!entry){
		return
	}

	let trimmedText = text.trim()
	let spaceIndex = trimmedText.lastIndexOf(` `)
	let ids = Object.keys(persons).map(Number)
	let newPersonId = ids.length > 0 ? Math.max(...ids) + 1 : 1
	let touchedIds = new Set([ownerId, newPersonId])

	persons[newPersonId] = {
		names : {
			preferredVariantIndex : 0,
			variants : [
				{
					firstName : spaceIndex == -1 ? trimmedText : trimmedText.slice(0, spaceIndex).trim(),
					lastName : spaceIndex == -1 ? null : trimmedText.slice(spaceIndex + 1).trim() || null,
					links : [],
					note : null
				}
			]
		}
	}

	let otherMatches = (plainTextRelationIndex[normalizeNameText(text)] ?? []).filter((match) => !(match.ownerId == ownerId && match.role == role))

	convertTextEntryToPerson(ownerId, role, entry, newPersonId)
	syncReciprocalRelation(ownerId, role, newPersonId)

	for(let match of otherMatches){
		let otherOwner = persons[match.ownerId]
		let otherEntry = otherOwner?.relations?.[match.role]?.find((relationEntry) => relationEntry.personId == null && relationEntry.text === match.text)

		if(!otherEntry || match.ownerId == newPersonId || getLinkedRole(otherOwner, newPersonId)){
			continue
		}

		if(!window.confirm(`Also link ${getNameLabel(otherOwner)}\u2019s ${relationRoleSingularLabels[match.role]} \u201c${match.text}\u201d to this new profile?`)){
			continue
		}

		convertTextEntryToPerson(match.ownerId, match.role, otherEntry, newPersonId)
		syncReciprocalRelation(match.ownerId, match.role, newPersonId)

		touchedIds.add(match.ownerId)
	}

	rebuildPlainTextRelationIndex()

	for(let touchedId of touchedIds){
		runRelationInference(touchedId)
	}

	saveData()
	viewPerson()
}

// When a person is deleted the people who had them as a relative keep the name as plain text with the sources that were typed in, an entry that only had inferred sources is dropped, links that were kept from being worked out for the deleted person are forgotten, the deleted person's own relations are cleared so they cannot bring anything back, and what can be worked out again is worked out for the people who are left
function unlinkPersonFromRelations(personId) {
	let deletedPerson = persons[personId]

	if(!deletedPerson){
		return
	}

	let nameText = getNameLabel(deletedPerson)
	let affectedIds = new Set()

	for(let [id, person] of Object.entries(persons)){
		if(Number(id) == personId || !person.relations){
			continue
		}

		for(let role of relationRoles){
			let list = person.relations[role]

			for(let index = list.length - 1; index >= 0; index--){
				let entry = list[index]

				if(entry.personId !== personId){
					continue
				}

				let manualVariants = getManualVariants(entry)

				affectedIds.add(Number(id))

				if(manualVariants.length == 0){
					list.splice(index, 1)

					continue
				}

				list[index] = {
					text : nameText,
					variants : manualVariants.map(copyVariantWithoutInference),
					preferredVariantIndex : Math.max(manualVariants.indexOf(entry.variants[entry.preferredVariantIndex]), 0)
				}
			}
		}

		if(Array.isArray(person.relations.blockedInferences)){
			person.relations.blockedInferences = person.relations.blockedInferences.filter((key) => !key.endsWith(`:${personId}`))
		}

		cleanupRelations(person)
	}

	delete deletedPerson.relations

	rebuildPlainTextRelationIndex()

	for(let affectedId of affectedIds){
		runRelationInference(affectedId)
	}
}

// The dialog is a copy of the lists of the person on screen, and a draft of the selected source is the one the boxes show
function getRelationsDraftEntries() {
	return relationsDraft.entries[relationsDraft.role]
}

function getSelectedRelationsEntry() {
	return getRelationsDraftEntries()[relationsDraft.selectedEntryIndex]
}

function getSelectedRelationsVariant() {
	return getSelectedRelationsEntry()?.variants[relationsDraft.selectedVariantIndex]
}

// A person can only be linked once to the person on screen, under one role, so someone already in any list of the draft is not offered again, except someone who is only there because the page worked it out, who can be given a typed source of their own
function getDraftLinkedRole(personId) {
	return relationRoles.find((role) => relationsDraft.entries[role].some((entry) => entry.personId === personId)) ?? null
}

function canLinkRelation(personId, activeId) {
	if(personId == activeId || !persons[personId]){
		return false
	}

	let linkedRole = getDraftLinkedRole(personId)

	if(!linkedRole){
		return true
	}

	let linkedEntry = relationsDraft.entries[linkedRole].find((entry) => entry.personId === personId)

	return linkedRole == relationsDraft.role && getManualVariants(linkedEntry).length == 0
}

// The selection goes to the first entry of the side on show and to its starred source
function selectFirstRelationsEntry() {
	relationsDraft.selectedEntryIndex = 0
	relationsDraft.selectedVariantIndex = getSelectedRelationsEntry()?.preferredVariantIndex ?? 0
}

// The dialog works on copies of all three lists, so Cancel throws every change away, it opens on the side that was asked for
function openRelationsDialog(initialRole = `parents`) {
	let person = persons[activeHistory.at(-1)]

	if(!isEditMode || !person){
		return
	}

	relationsDraft.personId = activeHistory.at(-1)
	relationsDraft.role = initialRole
	relationsDraft.entries = {}
	relationsDraft.addedKeys = new Set()
	relationsDraft.confirmedKeys = new Set()

	for(let role of relationRoles){
		relationsDraft.entries[role] = JSON.parse(JSON.stringify(person.relations?.[role] ?? [])).filter(isRenderableRelationEntry)

		// What each source said when the dialog opened, kept on the copy only so that saving can tell whether a source was added, a source the page worked out has no source of the user so it starts from nothing
		for(let entry of relationsDraft.entries[role]){
			for(let variant of entry.variants){
				variant.baselineEntries = variant.isAutoInferred ? [] : reconcileSourceEntries(variant.note ?? ``, variant.sourceEntries, variant.sourceAddedAt)
			}
		}
	}

	// The other parent of a child is whoever else is listed as a parent of that child, it is kept on the copy of the entry as coParent, with the one that was there when the dialog opened as originalCoParent, so saving knows whether it was changed or removed, neither is ever written to the person
	for(let entry of relationsDraft.entries.children){
		if(entry.personId == null){
			continue
		}

		let otherParentEntry = (persons[entry.personId]?.relations?.parents ?? []).find((parentEntry) => parentEntry.personId !== relationsDraft.personId && isRenderableRelationEntry(parentEntry))
		let coParent = !otherParentEntry ? null : otherParentEntry.personId != null ? { personId : otherParentEntry.personId } : { text : otherParentEntry.text }

		entry.coParent = coParent
		entry.originalCoParent = coParent ? { ...coParent } : null
	}

	selectFirstRelationsEntry()
	fillRelationsForm()
	renderRelationsDialog()

	document.getElementById(`relationsDialog`).showModal()
}

function closeRelations() {
	document.getElementById(`relationsDialog`).close()
}

// Writes the note and the links boxes into the selected source, a source worked out by the page is not edited
function syncRelationsFromForm() {
	let variant = getSelectedRelationsVariant()

	if(!variant || variant.isAutoInferred){
		return
	}

	let note = document.getElementById(`relationsNote`).value.trim()

	variant.note = note == `` ? null : note
	variant.links = readDynamicLinks(`relationsLinks`)

	if(relationsDraft.role == `partners`){
		syncPartnerDatesFromForm(variant)
	}
}

// The boxes always show the selected source, they are only filled when the selection changes so typing is never interrupted, the links are drawn with the rest of the editor
function fillRelationsForm() {
	let variant = getSelectedRelationsVariant()

	document.getElementById(`relationsNote`).value = variant?.note ?? ``

	setSourceListEntries(document.getElementById(`relationsNote`), !variant || variant.isAutoInferred ? [] : variant.baselineEntries ?? reconcileSourceEntries(variant.note ?? ``, variant.sourceEntries, variant.sourceAddedAt))

	document.getElementById(`relationsCoParentSearch`).value = ``

	fillPartnerDatesForm(variant)
}

function renderRelationsDialog() {
	for(let role of relationRoles){
		document.getElementById(`${role}Tab`).className = role == relationsDraft.role ? `selected` : ``
	}

	document.getElementById(`openAddRelationButton`).textContent = `+ Add ${uppercaseFirst(relationRoleSingularLabels[relationsDraft.role])}`

	renderRelationsEntries()
	renderRelationsEditor()
}

// Every keystroke in the other boxes keeps the selected source up to date, and every keystroke in the search box of the other parent lists the people who match
function updateRelationsDialog(event) {
	if(event?.target.id == `relationsCoParentSearch`){
		renderCoParentSuggestions()

		return
	}

	syncRelationsFromForm()
	renderRelationsEditor()
}

// What the add dialog is asking for, the person or the words that are being added, the other parent when a child is being added, and the kind of link of the new entry, the dialog is a second dialog on top of the relations dialog and adds one entry to its copy of the lists
let addRelationDraft = {
	role : `parents`,
	target : null,
	coParent : null,
	previousCoParents : [],
	subtype : `unknown`
}

// Everyone who is already the other parent of a child of the person on screen, from the copy of the children in the relations dialog, and from the other parents listed on those children, a person with a page is counted once, and a name written as plain text is counted once for each spelling
function collectPreviousCoParents() {
	let previousCoParents = []
	let seenKeys = new Set()

	for(let entry of relationsDraft.entries.partners){
		let candidate = entry.personId != null ? { personId : entry.personId } : entry.isNew ? {
			isNew : true,
			firstName : entry.firstName ?? null,
			lastName : entry.lastName ?? null,
			gender : entry.gender ?? null,
			birth : entry.birth ?? null,
			death : entry.death ?? null,
			isDeceased : entry.isDeceased ?? false
		} : { text : entry.text }

		if(candidate.personId !== undefined && (!persons[candidate.personId] || candidate.personId === relationsDraft.personId)){
			continue
		}

		let key = getCoParentKey(candidate)

		if(!seenKeys.has(key)){
			seenKeys.add(key)
			previousCoParents.push(candidate)
		}
	}

	for(let entry of relationsDraft.entries.children){
		if(entry.personId == null && !entry.isNew){
			continue
		}

		let candidates = []

		if(entry.coParent){
			candidates.push(entry.coParent)
		}

		for(let parentEntry of persons[entry.personId]?.relations?.parents ?? []){
			if(parentEntry.personId !== relationsDraft.personId && isRenderableRelationEntry(parentEntry)){
				candidates.push(parentEntry.personId != null ? { personId : parentEntry.personId } : { text : parentEntry.text })
			}
		}

		for(let candidate of candidates){
			let isPerson = candidate.personId !== undefined

			if(isPerson && (!persons[candidate.personId] || candidate.personId === relationsDraft.personId)){
				continue
			}

			let key = getCoParentKey(candidate)

			if(!seenKeys.has(key)){
				seenKeys.add(key)
				previousCoParents.push(candidate)
			}
		}
	}

	return previousCoParents
}

function getCoParentLabel(coParent) {
	if(coParent.personId !== undefined){
		return getNameLabel(persons[coParent.personId])
	}

	return coParent.isNew ? getPendingPersonName(coParent) : coParent.text
}

// Opens on the side that is on show in the relations dialog, with nothing chosen and the kind of link not known
function openAddRelationDialog() {
	syncRelationsFromForm()

	let role = relationsDraft.role

	addRelationDraft = {
		role : role,
		target : null,
		coParent : null,
		previousCoParents : role == `children` ? collectPreviousCoParents() : [],
		subtype : `unknown`
	}

	document.getElementById(`addRelationTitle`).textContent = `Add ${relationRoleSingularLabels[role]}`
	document.getElementById(`addRelationSearch`).value = ``
	document.getElementById(`addCoParentSearch`).value = ``
	document.getElementById(`addRelationIssue`).textContent = ``

	renderAddRelationDialog()

	document.getElementById(`addRelationDialog`).showModal()
}

function closeAddRelationDialog() {
	document.getElementById(`addRelationDialog`).close()
}

function renderAddRelationDialog() {
	renderAddRelationTarget()
	renderAddCoParent()
	renderAddRelationChoices()
}

// Every keystroke in either search box lists the people who match
function updateAddRelationDialog(event) {
	let id = event?.target.id ?? ``

	if(id == `addRelationSearch`){
		renderAddRelationSuggestions()
	} else if(id == `addCoParentSearch`){
		renderAddCoParentSuggestions()
	} else if(id.startsWith(`addTargetNew`)){
		updateNewPersonSummary(`target`)
	} else if(id.startsWith(`addCoParentNew`)){
		updateNewPersonSummary(`coParent`)
	}
}

// The chosen person or name is shown as a row that can be removed, and the search box is only there while nothing is chosen
function renderAddRelationTarget() {
	let target = addRelationDraft.target

	document.getElementById(`addRelationSelected`).innerHTML = !target ? `` : `<div class="entry person"><span class="text">${escapeHtml(getCoParentLabel(target))}${target.isNew ? ` (new)` : ``}</span><span class="meta">${target.isNew ? `New` : `Person`}</span><span class="remove" onclick="clearAddRelationTarget()">remove</span></div>`
	document.getElementById(`addRelationSearch`).hidden = Boolean(target)

	renderAddRelationSuggestions()
	renderNewPersonFields(`target`)
}

// The people who match what is typed, the person on screen and anyone already linked to them under any role are not offered, and the words are offered as a new person to create
function renderAddRelationSuggestions() {
	let suggestionsElement = document.getElementById(`addRelationSuggestions`)
	let text = document.getElementById(`addRelationSearch`).value.trim()

	if(addRelationDraft.target || text == ``){
		suggestionsElement.innerHTML = ``

		return
	}

	let terms = splitSearchTerms(text)
	let personMatches = findPersonMatches(terms)
		.filter((match) => persons[Number(match.id)] && Number(match.id) != relationsDraft.personId && !getDraftLinkedRole(Number(match.id)))
		.slice(0, 8)

	suggestionsElement.innerHTML = `${personMatches.map((match) => `<div class="entry person" data-person onclick="setAddRelationTargetPerson(${match.id})"><span class="text">${buildHighlightHtml(match.text, terms)}</span><span class="meta">Person</span></div>`).join(``)}<div class="entry person" onclick="setAddRelationTargetNew()"><span class="text">Create new person \u201c${escapeHtml(text)}\u201d</span><span class="meta">New</span></div>`
}

// A person can only be linked once to the person on screen, under one role, and the other parent can not be the child
function setAddRelationTargetPerson(personId) {
	if(!persons[personId] || personId == relationsDraft.personId || getDraftLinkedRole(personId)){
		return
	}

	addRelationDraft.target = { personId : personId }

	if(addRelationDraft.coParent?.personId === personId){
		addRelationDraft.coParent = null
	}

	document.getElementById(`addRelationSearch`).value = ``
	document.getElementById(`addRelationIssue`).textContent = ``

	renderAddRelationDialog()
}

// A person who does not exist yet is only an object in the draft, { isNew, firstName, nickname, lastName, birthName, gender, birth, death, isDeceased }, nothing is added to the people until the relations dialog is saved, so cancelling either dialog leaves nothing behind, gender is the value of one of the options or null, and birth and death are { day, month, year } as typed or null when nothing was typed
function getNewPersonFromText(text) {
	let trimmedText = text.trim()
	let spaceIndex = trimmedText.lastIndexOf(` `)

	return {
		isNew : true,
		firstName : spaceIndex == -1 ? trimmedText : trimmedText.slice(0, spaceIndex).trim(),
		nickname : null,
		lastName : spaceIndex == -1 ? null : trimmedText.slice(spaceIndex + 1).trim() || null,
		birthName : null,
		gender : null,
		birth : null,
		death : null,
		isDeceased : false
	}
}

function getPendingPersonName(pendingPerson) {
	return formatNameText(pendingPerson)
}

// The quick-create panel of the person being added, which is either the person being linked or their other parent, each has its own boxes, named with a prefix
function getNewPersonFieldPrefix(which) {
	return which == `target` ? `addTargetNew` : `addCoParentNew`
}

// Builds the boxes of the panel from the pending person with the same helper that the new person dialog uses, which is only done when the panel opens, so typing is never interrupted
function fillNewPersonForm(which) {
	let pendingPerson = addRelationDraft[which]

	document.getElementById(which == `target` ? `addRelationNewPersonFields` : `addCoParentNewPersonFields`).innerHTML = buildPersonCreateHtml(getNewPersonFieldPrefix(which), pendingPerson)

	renderNewPersonFields(which)
}

// Writes the boxes into the pending person and answers what is wrong with it, read and judged by the same helpers as the new person dialog
function syncNewPersonFromForm(which) {
	let pendingPerson = addRelationDraft[which]

	Object.assign(pendingPerson, readPersonCreateState(getNewPersonFieldPrefix(which)))

	return getPersonCreateIssue(pendingPerson)
}

// Shows the panel when the person is a pending new one and hides it otherwise, the deceased box and the red name boxes are kept up to date by the shared helper, the gender buttons and the text of what is wrong belong to the shared helpers as well
function renderNewPersonFields(which) {
	let pendingPerson = addRelationDraft[which]
	let containerElement = document.getElementById(which == `target` ? `addRelationNewPersonFields` : `addCoParentNewPersonFields`)

	containerElement.hidden = !pendingPerson?.isNew

	if(!pendingPerson?.isNew){
		return
	}

	updatePersonCreateForm(getNewPersonFieldPrefix(which))
}

// Every keystroke in the panel keeps the pending person up to date, and the chip that shows its name
function updateNewPersonSummary(which) {
	syncNewPersonFromForm(which)

	if(which == `target`){
		renderAddRelationTarget()
	} else {
		renderAddCoParent()
	}
}

function setAddRelationTargetNew() {
	let text = document.getElementById(`addRelationSearch`).value.trim()

	if(text == ``){
		return
	}

	addRelationDraft.target = getNewPersonFromText(text)

	document.getElementById(`addRelationSearch`).value = ``
	document.getElementById(`addRelationIssue`).textContent = ``

	renderAddRelationDialog()
	fillNewPersonForm(`target`)
}

function clearAddRelationTarget() {
	addRelationDraft.target = null

	renderAddRelationDialog()
}

// Enter picks the first person in the list or otherwise creates a new person from the words, and it never adds the entry
function handleAddRelationSearchKey(event) {
	if(event.key != `Enter`){
		return
	}

	event.preventDefault()

	let firstPerson = document.querySelector(`#addRelationSuggestions>.entry[data-person]`)

	if(firstPerson){
		firstPerson.click()
	} else {
		setAddRelationTargetNew()
	}
}

// The other parent is asked for whenever a child is being added, whether the child already has a page or is about to get one, the people who are already the other parent of a child are one click each, and anyone else can be searched for
function renderAddCoParent() {
	let isShown = addRelationDraft.role == `children`
	let childId = addRelationDraft.target?.personId
	let coParent = addRelationDraft.coParent
	let pills = addRelationDraft.previousCoParents.filter((previousCoParent) => previousCoParent.personId === undefined || previousCoParent.personId !== childId)

	document.getElementById(`addCoParentSection`).hidden = !isShown

	if(!isShown){
		return
	}

	document.getElementById(`addPreviousCoParents`).innerHTML = pills
		.map((previousCoParent, index) => `<div class="choice${isSameCoParent(previousCoParent, coParent) ? ` selected` : ``}" onclick="chooseAddPreviousCoParent(${addRelationDraft.previousCoParents.indexOf(previousCoParent)})">${escapeHtml(getCoParentLabel(previousCoParent))}</div>`)
		.join(``)
	document.getElementById(`addCoParentSelected`).innerHTML = !coParent ? `` : `<div class="entry person"><span class="text">${escapeHtml(getCoParentLabel(coParent))}${coParent.isNew ? ` (new)` : coParent.text !== undefined ? ` (plain text)` : ``}</span><span class="meta">${coParent.isNew ? `New` : coParent.text !== undefined ? `Text` : `Person`}</span><span class="remove" onclick="clearAddCoParent()">remove</span></div>`
	document.getElementById(`addCoParentSearch`).hidden = Boolean(coParent)

	renderAddCoParentSuggestions()
	renderNewPersonFields(`coParent`)
}

// Choosing the other parent who is already chosen clears them again
function chooseAddPreviousCoParent(index) {
	let previousCoParent = addRelationDraft.previousCoParents[index]

	addRelationDraft.coParent = isSameCoParent(previousCoParent, addRelationDraft.coParent) ? null : JSON.parse(JSON.stringify(previousCoParent))

	renderAddCoParent()

	if(addRelationDraft.coParent?.isNew){
		fillNewPersonForm(`coParent`)
	}
}

// The people who match what is typed, the person on screen and the child are not offered
function renderAddCoParentSuggestions() {
	let suggestionsElement = document.getElementById(`addCoParentSuggestions`)
	let text = document.getElementById(`addCoParentSearch`).value.trim()

	if(addRelationDraft.coParent || text == ``){
		suggestionsElement.innerHTML = ``

		return
	}

	let terms = splitSearchTerms(text)
	let personMatches = findPersonMatches(terms)
		.filter((match) => persons[Number(match.id)] && Number(match.id) != relationsDraft.personId && Number(match.id) != addRelationDraft.target?.personId)
		.slice(0, 8)

	suggestionsElement.innerHTML = `${personMatches.map((match) => `<div class="entry person" data-person onclick="setAddCoParentPerson(${match.id})"><span class="text">${buildHighlightHtml(match.text, terms)}</span><span class="meta">Person</span></div>`).join(``)}<div class="entry person" onclick="setAddCoParentNew()"><span class="text">Create new person \u201c${escapeHtml(text)}\u201d</span><span class="meta">New</span></div>`
}

function setAddCoParentPerson(personId) {
	if(!persons[personId] || personId == relationsDraft.personId || personId == addRelationDraft.target?.personId){
		return
	}

	addRelationDraft.coParent = { personId : personId }

	document.getElementById(`addCoParentSearch`).value = ``

	renderAddCoParent()
}

function setAddCoParentNew() {
	let text = document.getElementById(`addCoParentSearch`).value.trim()

	if(text == ``){
		return
	}

	addRelationDraft.coParent = getNewPersonFromText(text)

	document.getElementById(`addCoParentSearch`).value = ``

	renderAddCoParent()
	fillNewPersonForm(`coParent`)
}

function clearAddCoParent() {
	addRelationDraft.coParent = null

	renderAddCoParent()
}

// Enter picks the first person in the list or otherwise creates a new person from the words, and it never adds the entry
function handleAddCoParentSearchKey(event) {
	if(event.key != `Enter`){
		return
	}

	event.preventDefault()

	let firstPerson = document.querySelector(`#addCoParentSuggestions>.entry[data-person]`)

	if(firstPerson){
		firstPerson.click()
	} else {
		setAddCoParentNew()
	}
}

// The kind of link of the new entry is chosen here, so the entry is complete when it is added, choosing the one that is already chosen goes back to unknown
function renderAddRelationChoices() {
	document.getElementById(`addRelationSubtypeChoices`).innerHTML = relationSubtypes[addRelationDraft.role]
		.map((subtype, index) => `<div class="choice${subtype === addRelationDraft.subtype ? ` selected` : ``}" onclick="chooseAddRelationSubtype(${index})">${relationSubtypeLabels[subtype]}</div>`)
		.join(``)
}

function chooseAddRelationSubtype(index) {
	let subtype = relationSubtypes[addRelationDraft.role][index]

	addRelationDraft.subtype = addRelationDraft.subtype == subtype ? `unknown` : subtype

	renderAddRelationChoices()
}

// Adds the new entry to the copy of the list in the relations dialog, with one typed source that has the kind of link chosen, a child with a page gets the other parent that was chosen, the new entry is selected in the relations dialog, which is drawn again, and nothing reaches the person until that dialog is saved, a person with a page who is added is remembered in addedKeys, because adding someone by hand lets the page work out their link again
function confirmAddRelation(event) {
	event.preventDefault()

	let target = addRelationDraft.target

	if(!target){
		document.getElementById(`addRelationIssue`).textContent = `\u26a0 Choose a person or type a name first.`

		return
	}

	if(target.personId !== undefined && (!persons[target.personId] || getDraftLinkedRole(target.personId))){
		document.getElementById(`addRelationIssue`).textContent = `\u26a0 This person is already linked.`

		return
	}

	let issue = target.isNew ? syncNewPersonFromForm(`target`) : ``

	if(issue != ``){
		showPersonCreateIssue(getNewPersonFieldPrefix(`target`), issue)

		return
	}

	if(addRelationDraft.role == `children` && addRelationDraft.coParent?.isNew){
		issue = syncNewPersonFromForm(`coParent`)

		if(issue != ``){
			showPersonCreateIssue(getNewPersonFieldPrefix(`coParent`), issue, `Other parent: `)

			return
		}
	}

	syncRelationsFromForm()

	let role = addRelationDraft.role
	let entries = relationsDraft.entries[role]
	let variant = {
		...getBlankRelationVariant(),
		subtype : addRelationDraft.subtype
	}
	let entry = target.personId !== undefined ? {
		personId : target.personId,
		variants : [variant],
		preferredVariantIndex : 0
	} : {
		...JSON.parse(JSON.stringify(target)),
		variants : [variant],
		preferredVariantIndex : 0
	}

	if(role == `children`){
		entry.coParent = addRelationDraft.coParent ? JSON.parse(JSON.stringify(addRelationDraft.coParent)) : null
		entry.originalCoParent = null
	}

	entries.push(entry)

	if(target.personId !== undefined){
		relationsDraft.addedKeys.add(buildBlockedInferenceKey(role, target.personId))
	}

	relationsDraft.role = role
	relationsDraft.selectedEntryIndex = entries.length - 1
	relationsDraft.selectedVariantIndex = 0

	closeAddRelationDialog()
	fillRelationsForm()
	renderRelationsDialog()
}

// Changing side keeps what was typed on the side being left
function switchRelationsRole(role) {
	if(role == relationsDraft.role){
		return
	}

	syncRelationsFromForm()

	relationsDraft.role = role

	selectFirstRelationsEntry()
	fillRelationsForm()
	renderRelationsDialog()
}

function selectRelationsEntry(index) {
	syncRelationsFromForm()

	relationsDraft.selectedEntryIndex = index
	relationsDraft.selectedVariantIndex = getSelectedRelationsEntry().preferredVariantIndex

	fillRelationsForm()
	renderRelationsEntries()
	renderRelationsEditor()
}

function selectRelationsVariant(index) {
	syncRelationsFromForm()

	relationsDraft.selectedVariantIndex = index

	fillRelationsForm()
	renderRelationsEditor()
}

// Takes a whole entry out of the copy, the sources that were typed in and the ones the page worked out, nothing is lost for good because Cancel throws the copy away, when the page had worked the link out, saving records that it must not be worked out again until the person is added by hand, the click is stopped from reaching the row
function removeRelationsEntry(event, index) {
	event.stopPropagation()
	syncRelationsFromForm()

	let entries = getRelationsDraftEntries()

	entries.splice(index, 1)

	relationsDraft.selectedEntryIndex = Math.min(relationsDraft.selectedEntryIndex, Math.max(entries.length - 1, 0))
	relationsDraft.selectedVariantIndex = entries[relationsDraft.selectedEntryIndex]?.preferredVariantIndex ?? 0

	fillRelationsForm()
	renderRelationsDialog()
}

// A new source is added to the selected entry and selected
function addRelationsVariant() {
	let entry = getSelectedRelationsEntry()

	if(!entry){
		return
	}

	syncRelationsFromForm()

	entry.variants.push(getBlankRelationVariant())

	relationsDraft.selectedVariantIndex = entry.variants.length - 1

	fillRelationsForm()
	renderRelationsEditor()
}

// The star is inside a row that selects itself when clicked, so the click is stopped from reaching the row
function starRelationsVariant(event, index) {
	event.stopPropagation()

	getSelectedRelationsEntry().preferredVariantIndex = index

	renderRelationsEntries()
	renderRelationsEditor()
}

// Confirm turns a source that the page worked out, on its own or carried by a typed source, into a typed source that the user has checked, the session source is not added to it, what the page worked out is taken off it, a note that the page wrote is dropped and a note the user wrote stays, and the source gets the star, isConfirmed marks it as checked so the page does not put what it worked out onto it again, the other side gets the same source when the dialog is saved, because every typed source is mirrored, and the link is not recorded as removed, because it is still there
function confirmRelationsVariant(event, index) {
	event.stopPropagation()

	confirmRelationsVariantAt(index)
}

// The confirming itself, shared by the Confirm pill and by adding a source to a source that carries something the page worked out
function confirmRelationsVariantAt(index) {
	syncRelationsFromForm()

	let entry = getSelectedRelationsEntry()
	let variant = entry?.variants[index]

	if(!variant || !(variant.isAutoInferred || variant.hasInference === true)){
		return
	}

	let hasCustomNote = typeof variant.note == `string` && variant.note != `` && !variant.note.includes(`computationally inferred`)

	variant.isAutoInferred = false
	variant.isConfirmed = true
	variant.inferenceId = null
	variant.derivedFrom = null
	variant.isQuestioned = false

	delete variant.hasInference
	delete variant.inferenceNote

	if(!hasCustomNote){
		variant.note = null
	}

	entry.preferredVariantIndex = index
	relationsDraft.selectedVariantIndex = index

	if(entry.personId != null){
		relationsDraft.confirmedKeys.add(buildBlockedInferenceKey(relationsDraft.role, entry.personId))
	}

	fillRelationsForm()
	renderRelationsDialog()
}

// Adding a source to a relation is the user checking it, so everything the page worked out for that person under this role is confirmed with it, whichever kind of link it is, a source that has no kind yet takes the kind of what the page worked out, a typed source of the same kind takes over the row that the page worked out, it is dropped and the typed source is marked as checked so the page does not put it back, a typed source that carries an inference is confirmed as it is, every other inferred row is confirmed as its own row with the Confirm pill, and the source that was added stays as the user typed it
function confirmRelationsInferenceForAddedSource() {
	syncRelationsFromForm()

	let entry = getSelectedRelationsEntry()
	let variant = getSelectedRelationsVariant()

	if(!entry || !variant || variant.isAutoInferred || typeof variant.note != `string` || variant.note == ``){
		return
	}

	let isInferred = (entryVariant) => entryVariant !== variant && (entryVariant.isAutoInferred || entryVariant.hasInference === true)

	if(variant.hasInference !== true && !entry.variants.some(isInferred)){
		return
	}

	let preferredVariant = entry.variants[entry.preferredVariantIndex]
	let inferredVariants = entry.variants.filter((entryVariant) => entryVariant.isAutoInferred && entryVariant !== variant)
	let hasConfirmed = false

	if(variant.subtype === `unknown` && variant.hasInference !== true && variant.isConfirmed !== true){
		let adoptedVariant = inferredVariants.find((entryVariant) => entryVariant.subtype !== `unknown`)

		if(adoptedVariant){
			variant.subtype = adoptedVariant.subtype
		}
	}

	let takenOverVariants = inferredVariants.filter((entryVariant) => entryVariant.subtype === variant.subtype)

	if(variant.hasInference !== true && takenOverVariants.length > 0){
		entry.variants = entry.variants.filter((entryVariant) => !takenOverVariants.includes(entryVariant))

		variant.isConfirmed = true
		hasConfirmed = true
	}

	if(variant.hasInference === true){
		confirmRelationsVariantAt(entry.variants.indexOf(variant))
	}

	for(let otherVariant of entry.variants.filter(isInferred)){
		confirmRelationsVariantAt(entry.variants.indexOf(otherVariant))
	}

	if(hasConfirmed && entry.personId != null){
		relationsDraft.confirmedKeys.add(buildBlockedInferenceKey(relationsDraft.role, entry.personId))
	}

	entry.preferredVariantIndex = Math.max(entry.variants.indexOf(entry.variants.includes(preferredVariant) ? preferredVariant : variant), 0)
	relationsDraft.selectedVariantIndex = entry.variants.indexOf(variant)

	fillRelationsForm()
	renderRelationsDialog()
}

// The box is hidden for a source that the page worked out, so only the Use session source button can add a source to it, using it confirms that source, the session source becomes its own source and the Confirm pill is not needed, the note that the page wrote for it is dropped as it is when confirming with the pill
function confirmRelationsVariantForSessionSource() {
	let entry = getSelectedRelationsEntry()
	let variant = getSelectedRelationsVariant()

	if(!entry || !variant || !variant.isAutoInferred || sessionSourceText == ``){
		return
	}

	confirmRelationsVariantAt(entry.variants.indexOf(variant))

	variant.note = sessionSourceText

	fillRelationsForm()
	renderRelationsDialog()
	confirmRelationsInferenceForAddedSource()
}

document.addEventListener(`sourceadded`, (event) => {
	if(event.target.id != `relationsNote`){
		return
	}

	if(getSelectedRelationsVariant()?.isAutoInferred){
		confirmRelationsVariantForSessionSource()

		return
	}

	confirmRelationsInferenceForAddedSource()
})

// Any source can be removed, a typed one or one the page worked out, the star and the selection follow their sources, the star falls back to the first source when its own is removed, and an entry with no source left is removed
function removeRelationsVariant(event, index) {
	event.stopPropagation()
	syncRelationsFromForm()

	let entries = getRelationsDraftEntries()
	let entry = getSelectedRelationsEntry()

	entry.variants.splice(index, 1)

	if(entry.variants.length == 0){
		entries.splice(relationsDraft.selectedEntryIndex, 1)

		relationsDraft.selectedEntryIndex = Math.min(relationsDraft.selectedEntryIndex, Math.max(entries.length - 1, 0))
		relationsDraft.selectedVariantIndex = entries[relationsDraft.selectedEntryIndex]?.preferredVariantIndex ?? 0
	} else {
		if(entry.preferredVariantIndex == index){
			entry.preferredVariantIndex = 0
		} else if(entry.preferredVariantIndex > index){
			entry.preferredVariantIndex -= 1
		}

		if(relationsDraft.selectedVariantIndex > index){
			relationsDraft.selectedVariantIndex -= 1
		}

		relationsDraft.selectedVariantIndex = Math.min(relationsDraft.selectedVariantIndex, entry.variants.length - 1)
	}

	fillRelationsForm()
	renderRelationsDialog()
}

function chooseRelationSubtype(index) {
	let variant = getSelectedRelationsVariant()

	if(!variant || variant.isAutoInferred){
		return
	}

	variant.subtype = relationSubtypes[relationsDraft.role][index]

	if(variant.subtype != `separated`){
		delete variant.endDate

		let typedInputs = relationsDateInputs.get(variant)

		if(typedInputs){
			delete typedInputs.endDate
		}

		fillPartnerDatesForm(variant)
	}

	renderRelationsEntries()
	renderRelationsEditor()
}

// The entries of the side on show, the selected one is marked, the small mark after the kind of link is the same as in the cluster, and every entry can be removed
function renderRelationsEntries() {
	let entries = getRelationsDraftEntries()

	document.getElementById(`relationsEntries`).innerHTML = entries.length == 0 ? `` : `<div class="heading"><span>Entered ${relationRoleLabels[relationsDraft.role].toLowerCase()}</span></div>${entries.map((entry, index) => {
		let variant = getPreferredRelationVariant(entry)
		let hasConflict = entry.variants.some((entryVariant) => entryVariant.hasConflict)
		let isQuestioned = entry.variants.some((entryVariant) => entryVariant.isQuestioned)

		return `<div class="entry person${index == relationsDraft.selectedEntryIndex ? ` selected` : ``}" onclick="selectRelationsEntry(${index})"><span class="text">${escapeHtml(getRelationEntryLabel(entry))}${entry.isNew ? ` (new)` : entry.personId == null ? ` (plain text)` : ``}</span><span class="meta">${variant ? relationSubtypeLabels[variant.subtype] ?? `` : ``}${hasConflict ? ` !` : ``}${isQuestioned ? ` ?` : ``}</span><span class="remove" onclick="removeRelationsEntry(event, ${index})">remove</span></div>`
	}).join(``)}`
}

// The sources of the selected entry with the star, then the boxes for the selected source with the note first and the links under it, a source worked out by the page cannot be edited and says so, and a source that disagrees with the parents or that was worked out from parents that changed says so as well, the links are only redrawn when they are not the ones in the boxes already
function renderRelationsEditor() {
	let entry = getSelectedRelationsEntry()
	let variant = getSelectedRelationsVariant()
	let role = relationsDraft.role
	let variantsElement = document.getElementById(`relationsVariants`)
	let isEditable = Boolean(variant) && !variant.isAutoInferred

	variantsElement.innerHTML = !entry ? `` : `<div class="heading"><span>Entered sources \u00b7 ${escapeHtml(getRelationEntryLabel(entry))}</span><span class="action" onclick="addRelationsVariant()">+ add another</span></div>${entry.variants.map((entryVariant, index) => {
		return `<div class="entry${index == relationsDraft.selectedVariantIndex ? ` selected` : ``}" onclick="selectRelationsVariant(${index})"><span class="star" onclick="starRelationsVariant(event, ${index})">${index == entry.preferredVariantIndex ? `\u2605` : `\u2606`}</span><span class="text">${relationSubtypeLabels[entryVariant.subtype] ?? `Unknown`}${entryVariant.hasConflict ? ` !` : ``}${entryVariant.isQuestioned ? ` ?` : ``}</span><span class="meta">${entryVariant.isAutoInferred || entryVariant.hasInference === true ? `Inferred<span class="confirm" onclick="confirmRelationsVariant(event, ${index})">Confirm</span>` : ``}</span><span class="remove" onclick="removeRelationsVariant(event, ${index})">remove</span>${buildRelationVariantExtraHtml(entryVariant)}</div>`
	}).join(``)}`

	// The island of the sources says whose sources are in it
	document.getElementById(`relationsSourceCaption`).textContent = entry ? ` \u00b7 ${getRelationEntryLabel(entry)}` : ``

	document.getElementById(`relationsSubtypeHeading`).textContent = isEditable ? `Kind of link` : ``
	document.getElementById(`relationsSubtypeChoices`).innerHTML = !isEditable ? `` : relationSubtypes[role]
		.map((subtype, index) => `<div class="choice${subtype === variant.subtype ? ` selected` : ``}" onclick="chooseRelationSubtype(${index})">${relationSubtypeLabels[subtype]}</div>`)
		.join(``)

	let isPartnerEditable = isEditable && role == `partners`
	let isSeparated = isPartnerEditable && variant.subtype == `separated`
	let datesIssue = isPartnerEditable ? getPartnerDatesIssue(variant) : ``

	document.getElementById(`relationsPartnerDates`).hidden = !isPartnerEditable
	document.getElementById(`relationsDateHeading`).textContent = variant?.subtype == `married` ? `Married` : `Since`
	document.getElementById(`relationsEndDateHeading`).hidden = !isSeparated
	document.getElementById(`relationsEndDateInputs`).hidden = !isSeparated
	document.getElementById(`relationsNote`).hidden = !isEditable
	document.getElementById(`relationsLinks`).hidden = !isEditable

	renderDynamicLinks(`relationsLinks`, variant?.links ?? [], () => updateRelationsDialog())

	let noticeElement = document.getElementById(`relationsNotice`)
	let noticeParts = []

	if(variant?.isAutoInferred){
		noticeParts.push(`Worked out from the parents that were entered, it updates itself, give a source of your own with + add another, removing it stops it being worked out again until this person is added by hand.`)
	}

	if(variant?.hasInference){
		noticeParts.push(`The page also worked this kind of link out from the parents that were entered, it is shown with your source and updates itself, removing the source stops it being worked out again until this person is added by hand.`)
	}

	if(variant?.hasConflict){
		noticeParts.push(`This kind of link disagrees with what the parents entered for these two people say.`)
	}

	if(variant?.isQuestioned){
		noticeParts.push(`The parents this was worked out from have changed, check that it still holds.`)
	}

	if(datesIssue != ``){
		noticeParts.push(datesIssue)
	}

	noticeElement.textContent = noticeParts.join(` `)
	noticeElement.className = variant?.hasConflict || variant?.isQuestioned || datesIssue != `` ? `notice warning` : `notice`

	renderCoParentField()
}

// The other parent is only asked for when a child who has a page, or who is about to get one, is selected on the children side, a child written as plain text has no page to hold parents
function getSelectedCoParentChild() {
	if(relationsDraft.role != `children`){
		return null
	}

	let entry = getSelectedRelationsEntry()

	return entry && (entry.personId != null || entry.isNew) ? entry : null
}

// Shows the chosen other parent with a way to remove them, or when there is none the search box, the people who match are listed by renderCoParentSuggestions
function renderCoParentField() {
	let entry = getSelectedCoParentChild()
	let editorElement = document.getElementById(`relationsCoParentEditor`)

	editorElement.hidden = !entry

	if(!entry){
		return
	}

	let coParent = entry.coParent ?? null

	document.getElementById(`relationsCoParentSelected`).innerHTML = !coParent ? `` : `<div class="entry person"><span class="text">${escapeHtml(getCoParentLabel(coParent))}${coParent.isNew ? ` (new)` : coParent.text !== undefined ? ` (plain text)` : ``}</span><span class="meta">${coParent.isNew ? `New` : coParent.text !== undefined ? `Text` : `Person`}</span><span class="remove" onclick="clearChildCoParent()">remove</span></div>`
	document.getElementById(`relationsCoParentSearch`).hidden = Boolean(coParent)

	renderCoParentSuggestions()
}

// The people who match what is typed, the same as the main search box, the person on screen and the child are not offered, because neither can be the other parent of the child
function renderCoParentSuggestions() {
	let entry = getSelectedCoParentChild()
	let suggestionsElement = document.getElementById(`relationsCoParentSuggestions`)
	let text = document.getElementById(`relationsCoParentSearch`).value.trim()

	if(!entry || entry.coParent || text == ``){
		suggestionsElement.innerHTML = ``

		return
	}

	let terms = splitSearchTerms(text)
	let personMatches = findPersonMatches(terms)
		.filter((match) => persons[Number(match.id)] && Number(match.id) != relationsDraft.personId && Number(match.id) != entry.personId)
		.slice(0, 8)

	suggestionsElement.innerHTML = personMatches.map((match) => `<div class="entry person" data-person onclick="setChildCoParentPerson(${match.id})"><span class="text">${buildHighlightHtml(match.text, terms)}</span><span class="meta">Person</span></div>`).join(``)
}

function setChildCoParentPerson(personId) {
	let entry = getSelectedCoParentChild()

	if(!entry || !persons[personId] || personId == relationsDraft.personId || personId == entry.personId){
		return
	}

	entry.coParent = { personId : personId }

	document.getElementById(`relationsCoParentSearch`).value = ``

	renderCoParentField()
}

function clearChildCoParent() {
	let entry = getSelectedCoParentChild()

	if(!entry){
		return
	}

	entry.coParent = null

	renderCoParentField()
}

// Enter picks the first person in the list, and it never saves the dialog
function handleCoParentSearchKey(event) {
	if(event.key != `Enter`){
		return
	}

	event.preventDefault()

	document.querySelector(`#relationsCoParentSuggestions>.entry[data-person]`)?.click()
}

// Two other parents are the same when they are the same person, or the same name written as plain text
function isSameCoParent(firstCoParent, secondCoParent) {
	if(!firstCoParent || !secondCoParent){
		return !firstCoParent && !secondCoParent
	}

	return getCoParentKey(firstCoParent) == getCoParentKey(secondCoParent)
}

// What tells one other parent from another, the person, or the name of someone about to be created, or the name written as plain text, a pending new person is never the same as a person who already has a page
function getCoParentKey(coParent) {
	if(coParent.personId !== undefined){
		return `p${coParent.personId}`
	}

	return `${coParent.isNew ? `n` : `t`}${normalizeNameText(coParent.isNew ? getPendingPersonName(coParent) : coParent.text)}`
}

// The source of the link between the person on screen and the child, which the other parent gets as well, it is the starred source when that was typed in, otherwise the first one that was typed in, otherwise an empty one
function getCoParentTemplateVariant(activeId, childId) {
	let childEntry = findRelationEntry(persons[activeId], `children`, childId)
	let preferredVariant = childEntry ? getPreferredRelationVariant(childEntry) : null
	let templateVariant = preferredVariant && !preferredVariant.isAutoInferred ? preferredVariant : childEntry ? getManualVariants(childEntry)[0] : null
	let copy = copyVariantWithoutInference(templateVariant ?? getBlankRelationVariant())

	delete copy.hasConflict

	return copy
}

// Makes sure a person has a typed link to another in a role, with the given source, a link that is already typed is left as it is, so nothing is ever listed twice, a person who is linked to the other under a different role is left alone, adding the link by hand lets the page work it out again, and the other side is mirrored
function ensureManualRelation(ownerId, role, targetId, templateVariant) {
	let owner = persons[ownerId]

	if(!owner || !persons[targetId]){
		return
	}

	let linkedRole = getLinkedRole(owner, targetId)

	if(linkedRole && linkedRole != role){
		return
	}

	let entry = findRelationEntry(owner, role, targetId)

	if(!entry){
		entry = {
			personId : targetId,
			variants : [],
			preferredVariantIndex : 0
		}

		ensureRelations(owner)[role].push(entry)
	}

	if(getManualVariants(entry).length == 0){
		unblockInference(owner, role, targetId)

		entry.variants = [{ ...templateVariant }, ...entry.variants]
		entry.preferredVariantIndex = 0
	}

	syncReciprocalRelation(ownerId, role, targetId)
}

// Takes an other parent that was there when the dialog opened off the child, the typed sources go and the ones the page worked out stay, and the other side is taken out as well
function removeCoParentLink(childId, coParent) {
	let child = persons[childId]

	if(!child){
		return
	}

	if(coParent.personId !== undefined){
		let entry = findRelationEntry(child, `parents`, coParent.personId)

		if(entry){
			let preferredVariant = entry.variants[entry.preferredVariantIndex]

			entry.variants = entry.variants.filter((variant) => variant.isAutoInferred)

			if(entry.variants.length == 0){
				child.relations.parents = child.relations.parents.filter((parentEntry) => parentEntry !== entry)
			} else {
				entry.preferredVariantIndex = Math.max(entry.variants.indexOf(preferredVariant), 0)
			}
		}

		removeReciprocalRelation(childId, `parents`, coParent.personId)
	} else if(child.relations?.parents){
		child.relations.parents = child.relations.parents.filter((parentEntry) => !(parentEntry.personId == null && normalizeNameText(parentEntry.text) == normalizeNameText(coParent.text)))
	}

	cleanupRelations(child)
}

// What a saved child asks for in the other parent field, a removed or changed other parent is taken off first, a person with a page is linked both ways with the source of the child, and a name written as plain text is added to the parents of the child unless the same name is already there
function applyChildCoParent(entry, activeId, touchedIds) {
	let childId = entry.personId
	let coParent = entry.coParent ?? null
	let originalCoParent = entry.originalCoParent ?? null

	if(!persons[childId]){
		return
	}

	if(originalCoParent && !isSameCoParent(originalCoParent, coParent)){
		removeCoParentLink(childId, originalCoParent)

		touchedIds.add(childId)

		if(originalCoParent.personId !== undefined){
			touchedIds.add(originalCoParent.personId)
		}
	}

	if(!coParent){
		return
	}

	let templateVariant = getCoParentTemplateVariant(activeId, childId)

	if(coParent.personId !== undefined){
		if(!persons[coParent.personId] || coParent.personId === activeId || coParent.personId === childId){
			return
		}

		ensureManualRelation(coParent.personId, `children`, childId, templateVariant)
		ensureManualRelation(childId, `parents`, coParent.personId, templateVariant)

		touchedIds.add(coParent.personId)
		touchedIds.add(childId)
	} else if(coParent.text){
		let child = persons[childId]
		let isAlreadyListed = (child.relations?.parents ?? []).some((parentEntry) => parentEntry.personId == null && normalizeNameText(parentEntry.text) == normalizeNameText(coParent.text))

		if(!isAlreadyListed){
			ensureRelations(child).parents.push({
				text : coParent.text,
				variants : [{ ...templateVariant }],
				preferredVariantIndex : 0
			})
		}

		touchedIds.add(childId)
	}
}

// Makes a page for a pending new person, with the name and whatever else was filled in, the gender, a birth date, a death date, or the mark that they are deceased with no date, none of it has a link or a note, and the new person is the one with the next free id
function createPersonFromPending(pendingPerson) {
	return createPersonRecord(pendingPerson)
}

// Until the relations dialog is saved a person who does not exist yet is only { isNew, firstName, nickname, lastName, birthName, gender, birth, death, isDeceased } on an entry or on its other parent, so nothing is left behind when a dialog is cancelled, saving makes a page for each of them and puts { personId } in their place, the same name written twice in one save is one new person, made from the first one that was found, and the ids of the new people are answered so they take part in the inference
function materializePendingPeople() {
	let createdIds = new Map()
	let getCreatedId = (pendingPerson) => {
		let key = normalizeNameText(getPendingPersonName(pendingPerson))

		if(!createdIds.has(key)){
			createdIds.set(key, createPersonFromPending(pendingPerson))
		}

		return createdIds.get(key)
	}

	for(let role of relationRoles){
		for(let entry of relationsDraft.entries[role]){
			if(entry.isNew){
				entry.personId = getCreatedId(entry)

				for(let key of [`isNew`, `firstName`, `nickname`, `lastName`, `birthName`, `gender`, `birth`, `death`, `isDeceased`]){
					delete entry[key]
				}
			}

			if(entry.coParent?.isNew){
				entry.coParent = { personId : getCreatedId(entry.coParent) }
			}
		}
	}

	return [...createdIds.values()]
}

// The typed sources are written to the person and mirrored on the other side, the ones that were taken out are taken out of the other side first so a person who changes role is not left linked twice, the lists then take the dialog's copy, which still holds the sources the page worked out, and what can be worked out is worked out for the person and everyone who was touched, then viewPerson redraws the page and saves, a link that the page had worked out and that the dialog took away is recorded on both sides, so the page does not work it out again, and a person who was added by hand in the dialog is taken off that record again, a typed source whose kind of link matches a source that the page worked out on its own absorbs it before anything is worked out again
function saveRelations(event) {
	event.preventDefault()
	syncRelationsFromForm()

	let activeId = activeHistory.at(-1)
	let person = persons[activeId]

	if(!person){
		return
	}

	// A partner source with a date that is not valid is selected and the dialog stays open, the notice under the boxes says what is wrong with it
	for(let [entryIndex, entry] of relationsDraft.entries.partners.entries()){
		for(let [variantIndex, variant] of entry.variants.entries()){
			if(variant.isAutoInferred || getPartnerDatesIssue(variant) == ``){
				continue
			}

			relationsDraft.role = `partners`
			relationsDraft.selectedEntryIndex = entryIndex
			relationsDraft.selectedVariantIndex = variantIndex

			fillRelationsForm()
			renderRelationsDialog()

			return
		}
	}

	let touchedIds = new Set([activeId, ...materializePendingPeople()])
	let removedInferences = []

	for(let role of relationRoles){
		for(let existingEntry of person.relations?.[role] ?? []){
			if(existingEntry.personId == null){
				continue
			}

			touchedIds.add(existingEntry.personId)

			let draftEntry = relationsDraft.entries[role].find((entry) => entry.personId === existingEntry.personId)

			if(getManualVariants(existingEntry).length > 0 && (!draftEntry || getManualVariants(draftEntry).length == 0)){
				removeReciprocalRelation(activeId, role, existingEntry.personId)
			}

			if(!relationsDraft.confirmedKeys.has(buildBlockedInferenceKey(role, existingEntry.personId)) && getUnquestionedInferences(existingEntry).length > (draftEntry ? getUnquestionedInferences(draftEntry).length : 0)){
				removedInferences.push({
					role : role,
					targetId : existingEntry.personId
				})
			}
		}
	}

	// The moments of the sources are made when they are saved, each entry against the entries the variant had when the dialog opened, an entry that was there keeps its moment, an entry edited in its row keeps the moment of the row, only a new entry gets the moment of this save, and the copy that was only there for that is taken off
	let sourceRenames = getSourceRenames(document.getElementById(`relationsNote`))

	for(let role of relationRoles){
		for(let entry of relationsDraft.entries[role]){
			for(let variant of entry.variants){
				if(variant.isAutoInferred){
					writeSourceEntries(variant, [])
				} else {
					writeSourceEntries(variant, stampSourceEntries(variant.baselineEntries ?? [], variant.note ?? ``, sourceRenames))
				}

				delete variant.baselineEntries
			}
		}
	}

	for(let role of relationRoles){
		ensureRelations(person)[role] = relationsDraft.entries[role].map((entry) => {
			let { coParent, originalCoParent, ...savedEntry } = JSON.parse(JSON.stringify(entry))

			return savedEntry
		})
	}

	for(let role of relationRoles){
		for(let entry of person.relations[role]){
			absorbDuplicateInferences(entry)
		}
	}

	for(let role of relationRoles){
		for(let entry of person.relations[role]){
			if(entry.personId != null){
				touchedIds.add(entry.personId)

				syncReciprocalRelation(activeId, role, entry.personId)
			}
		}
	}

	for(let entry of relationsDraft.entries.children){
		if(entry.personId != null){
			applyChildCoParent(entry, activeId, touchedIds)
		}
	}

	for(let removedInference of removedInferences){
		let reciprocalRole = getReciprocalRole(removedInference.role)
		let target = persons[removedInference.targetId]
		let reciprocalEntry = target ? findRelationEntry(target, reciprocalRole, activeId) : null

		blockInference(person, removedInference.role, removedInference.targetId)

		if(reciprocalEntry && reciprocalEntry.variants.some((variant) => variant.isAutoInferred)){
			blockInference(target, reciprocalRole, activeId)
		}
	}

	for(let key of relationsDraft.addedKeys){
		let [role, targetText] = key.split(`:`)
		let targetId = Number(targetText)
		let draftEntry = relationsDraft.entries[role]?.find((entry) => entry.personId === targetId)

		if(draftEntry && getManualVariants(draftEntry).length > 0){
			unblockInference(person, role, targetId)

			if(persons[targetId]){
				unblockInference(persons[targetId], getReciprocalRole(role), activeId)
			}
		}
	}

	cleanupRelations(person)
	rebuildPlainTextRelationIndex()

	for(let touchedId of touchedIds){
		runRelationInference(touchedId)
	}

	closeRelations()
	viewPerson()
}

// The family constellation at the top of the directory, which stays in place while only the list under it scrolls, and which shows where the person under the pointer, or under the keyboard, stands in it, every person is a dot, the height of the dot is the year of birth, the people who are connected by parents, siblings, partners or children make one family tree, the trees stand side by side from the biggest to the smallest, and the people who are connected to nobody are grouped at the right end, hovering a tree draws a halo around it and clicking it filters the list of the directory below to the people of that tree, this part wraps the directory functions of scripts.js, which are read before this file, nothing here is saved, the picture is made again from the people every time the directory is drawn

// The colours of the picture, one set for each theme, the light set is what the picture always had, the dark set is a deep slate with softly glowing dots, the dots have the colours of the silhouettes of the profile, a person with no gender is grey, the set is chosen every time the picture is drawn, so the picture is drawn again when the theme is switched
let constellationColorSchemes = {
	dark : {
		activeRing : `rgba(238, 240, 244, .8)`,
		axisText : `rgba(154, 161, 174, .95)`,
		dotGlowPixels : 6,
		familyFill : `rgba(126, 168, 218, .1)`,
		familyGlow : `rgba(126, 168, 218, .95)`,
		familyRing : `rgba(126, 168, 218, .95)`,
		familyStroke : `rgba(126, 168, 218, .85)`,
		fadedLine : `rgba(200, 210, 230, .12)`,
		focusLine : `rgba(238, 240, 244, .85)`,
		genderColors : {
			male : `#7ea8da`,
			female : `#e07b9b`,
			[`non-binary`] : `#a98be0`,
			unknown : `#8a93a3`
		},
		hoverHaloRgb : `190, 200, 220`,
		hoverHaloStrokeRgb : `170, 180, 200`,
		labelBorder : `rgba(154, 161, 174, .5)`,
		labelFill : `rgba(26, 29, 35, .95)`,
		labelLifespan : `#9aa1ae`,
		labelName : `#eef0f4`,
		linkedFamilyLine : `rgba(126, 168, 218, .8)`,
		plainLine : `rgba(180, 190, 210, .34)`,
		pointedRingInner : `#eef0f4`,
		pointedRingOuter : `rgba(17, 19, 23, .95)`,
		relationRing : `rgba(126, 168, 218, .95)`,
		sharedAncestry : `rgba(255, 92, 92, .95)`,
		selectedHaloFill : `rgba(170, 180, 200, .12)`,
		selectedHaloStroke : `rgba(220, 226, 238, .7)`,
		undatedBand : `rgba(255, 255, 255, .05)`,
		unrelatedLine : `rgba(200, 210, 230, .07)`,
		yearLine : `rgba(255, 255, 255, .07)`
	},
	light : {
		activeRing : `rgba(0, 0, 0, .7)`,
		axisText : `rgba(110, 110, 110, .95)`,
		dotGlowPixels : 0,
		familyFill : `rgba(74, 118, 168, .07)`,
		familyGlow : `rgba(74, 118, 168, .9)`,
		familyRing : `rgba(74, 118, 168, .95)`,
		familyStroke : `rgba(74, 118, 168, .8)`,
		fadedLine : `rgba(90, 90, 90, .14)`,
		focusLine : `rgba(40, 40, 40, .85)`,
		genderColors : {
			male : `#4a76a8`,
			female : `#b55674`,
			[`non-binary`] : `#7b56b0`,
			unknown : `#808080`
		},
		hoverHaloRgb : `200, 200, 200`,
		hoverHaloStrokeRgb : `120, 120, 120`,
		labelBorder : `rgba(120, 120, 120, .55)`,
		labelFill : `rgba(255, 255, 255, .95)`,
		labelLifespan : `#808080`,
		labelName : `#111111`,
		linkedFamilyLine : `rgba(74, 118, 168, .75)`,
		plainLine : `rgba(90, 90, 90, .4)`,
		pointedRingInner : `#000000`,
		pointedRingOuter : `rgba(255, 255, 255, .95)`,
		relationRing : `rgba(74, 118, 168, .95)`,
		sharedAncestry : `rgba(200, 28, 28, .95)`,
		selectedHaloFill : `rgba(120, 120, 120, .16)`,
		selectedHaloStroke : `rgba(60, 60, 60, .75)`,
		undatedBand : `rgba(200, 200, 200, .2)`,
		unrelatedLine : `rgba(90, 90, 90, .08)`,
		yearLine : `rgba(150, 150, 150, .22)`
	}
}

function getConstellationColors() {
	return constellationColorSchemes[getActiveTheme()]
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

// The person that a click on a dot or on a row of the list has locked, the path from the person on screen to them stays drawn while the pointer is elsewhere, a second click on the same person opens them, null when nobody is locked, the lock is dropped whenever the directory closes or opens, and the links that the path can follow, who is linked to whom, which is worked out once for each picture and dropped when the picture is made again, and the text of the strip under the picture as it was last drawn, so the strip is only written again when it changed
let lockedConstellationPersonId = null

// The overlay of the partners who share close blood ancestry, it is only what is on screen, nothing is saved and nothing is written on a person, it is off whenever the directory opens or closes, the loops are worked out when the overlay is on and dropped when the picture is made again, a parent link counts for it when its kind is one of these, step and non-biological parents, which are the adoptive and foster ones, never count, and the furthest apart the partners and their shared ancestor may be, in generations, which is as far as second cousins
let isSharedAncestryShown = false
let sharedAncestryLoops = null
let sharedAncestryBloodSubtypes = [`biological`, `unknown`]
let sharedAncestryMaximumGenerations = 3
let constellationPathAdjacency = null
let constellationPathStripHtml = null

// The person under the pointer on the picture, the dot that is closest to the pointer, within the snap distance, the distance is wider than the dot, so a small dot is easy to aim at, and the pointer can be anywhere near it, the label that says who the dot is, and how much the rest of the picture fades while a person is under the pointer, the person and their parents, siblings, partners and children stay as they are, everybody else, in the same tree and in the other trees, fades to the same low strength
let hoveredConstellationPersonId = null
let constellationSnapRadiusPixels = 16
let constellationLabelFontPixels = 12
let constellationUnrelatedFadeFactor = .18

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

// A link counts for the path when a typed source holds it or when a source that the page worked out holds it and was not questioned, a link whose every source was questioned is going to go anyway, so it is not followed, a link the user took away is not on the list at all, and a link is followed in both directions, whichever of the two people it was written on
function isConstellationPathEntryActive(entry) {
	return !Array.isArray(entry.variants) || getManualVariants(entry).length > 0 || getUnquestionedInferences(entry).length > 0
}

function buildConstellationPathAdjacency() {
	let adjacency = new Map()

	for(let personId of Object.keys(persons).map(Number).sort((firstId, secondId) => firstId - secondId)){
		adjacency.set(personId, new Set())
	}

	for(let [personKey, person] of Object.entries(persons)){
		let personId = Number(personKey)

		for(let role of relationRoles){
			for(let entry of person.relations?.[role] ?? []){
				let relativeId = entry.personId == null ? null : Number(entry.personId)

				if(relativeId == null || relativeId == personId || !adjacency.has(relativeId) || !isConstellationPathEntryActive(entry)){
					continue
				}

				adjacency.get(personId).add(relativeId)
				adjacency.get(relativeId).add(personId)
			}
		}
	}

	return adjacency
}

// The shortest chain of people from one person to another, both ends included, found by looking at the people one step away, then two steps away, and so on, so the first time the target is reached is by the fewest steps, the people of a step are taken in the order of their ids, so the same chain is found every time when two are as short, a person is a chain of one when both are the same, and null when no chain links them or one of them is gone
function findConstellationPath(startId, targetId) {
	if(!persons[startId] || !persons[targetId]){
		return null
	}

	if(startId === targetId){
		return [startId]
	}

	constellationPathAdjacency = constellationPathAdjacency ?? buildConstellationPathAdjacency()

	let previousById = new Map([[startId, null]])
	let queue = [startId]

	for(let queueIndex = 0; queueIndex < queue.length; queueIndex++){
		let personId = queue[queueIndex]

		for(let neighbourId of [...(constellationPathAdjacency.get(personId) ?? [])].sort((firstId, secondId) => firstId - secondId)){
			if(previousById.has(neighbourId)){
				continue
			}

			previousById.set(neighbourId, personId)

			if(neighbourId === targetId){
				let path = []

				for(let stepId = targetId; stepId !== null; stepId = previousById.get(stepId)){
					path.unshift(stepId)
				}

				return path
			}

			queue.push(neighbourId)
		}
	}

	return null
}

// Who the blood parents of each person are, from the links that hold, written on either the child or the parent, a link counts when a typed source or a source the page worked out and that was not questioned holds it with a kind that is a blood kind
function buildBloodParentMap() {
	let parentMap = new Map()
	let addBloodLink = (parentId, childId, entry) => {
		if(parentId == null || childId == null || parentId === childId || !persons[parentId] || !persons[childId] || !Array.isArray(entry.variants)){
			return
		}

		if([...getManualVariants(entry), ...getUnquestionedInferences(entry)].some((variant) => sharedAncestryBloodSubtypes.includes(variant.subtype))){
			parentMap.set(childId, (parentMap.get(childId) ?? new Set()).add(parentId))
		}
	}

	for(let [personKey, person] of Object.entries(persons)){
		let personId = Number(personKey)

		for(let entry of person.relations?.parents ?? []){
			addBloodLink(entry.personId == null ? null : Number(entry.personId), personId, entry)
		}

		for(let entry of person.relations?.children ?? []){
			addBloodLink(personId, entry.personId == null ? null : Number(entry.personId), entry)
		}
	}

	return parentMap
}

// The people above a person, the person themselves at zero generations, with the fewest generations to each and the person one step down on the way to them, which is how the chain from an ancestor down to the person is read back
function findBloodAncestors(parentMap, personId, maximumGenerations) {
	let ancestors = new Map([[personId, {
		generations : 0,
		nextId : null
	}]])
	let level = [personId]

	for(let generations = 1; generations <= maximumGenerations && level.length > 0; generations++){
		let nextLevel = []

		for(let childId of level){
			for(let parentId of [...(parentMap.get(childId) ?? [])].sort((firstId, secondId) => firstId - secondId)){
				if(!ancestors.has(parentId)){
					ancestors.set(parentId, {
						generations : generations,
						nextId : childId
					})
					nextLevel.push(parentId)
				}
			}
		}

		level = nextLevel
	}

	return ancestors
}

// How the two people are related for their distances to the closest shared ancestor, the nearer one first, with the kinds of relation that the overlay finds, null for any other
function getSharedAncestryLabel(nearGenerations, farGenerations, apexCount) {
	if(nearGenerations == 0){
		return farGenerations == 1 ? `parent and child` : `${farGenerations == 2 ? `` : `great-`.repeat(farGenerations - 2)}grandparent and ${farGenerations == 2 ? `` : `great-`.repeat(farGenerations - 2)}grandchild`
	}

	if(nearGenerations == 1){
		return farGenerations == 1 ? (apexCount >= 2 ? `full siblings` : `half siblings`) : `${farGenerations == 2 ? `` : `great-`.repeat(farGenerations - 2)}aunt/uncle and ${farGenerations == 2 ? `` : `great-`.repeat(farGenerations - 2)}niece/nephew`
	}

	let degree = nearGenerations - 1
	let ordinalText = degree == 1 ? `1st` : degree == 2 ? `2nd` : `${degree}th`

	return `${ordinalText} cousins${farGenerations == nearGenerations ? `` : farGenerations - nearGenerations == 1 ? ` once removed` : ` ${farGenerations - nearGenerations} times removed`}`
}

// Every pair of partners, typed or worked out from the children they share, who are of the same blood closely enough, up to second cousins, a pair has one loop, the partner link between them, and from every closest shared ancestor the chain of parents and children down to each of the two, the closest shared ancestors are the shared ones that are not above another shared one, a tie by marriage alone, with no shared blood ancestor, is never found, the loops are in the order of the ids of the pair
function findSharedAncestryLoops() {
	let parentMap = buildBloodParentMap()
	let ancestorCache = new Map()
	let getAllAncestors = (personId) => {
		if(!ancestorCache.has(personId)){
			ancestorCache.set(personId, findBloodAncestors(parentMap, personId, 60))
		}

		return ancestorCache.get(personId)
	}
	let pairKeys = new Set()
	let loops = []

	for(let [personKey, person] of Object.entries(persons)){
		for(let entry of person.relations?.partners ?? []){
			let firstId = Number(personKey)
			let secondId = entry.personId == null ? null : Number(entry.personId)

			if(secondId == null || secondId === firstId || !persons[secondId] || !isConstellationPathEntryActive(entry)){
				continue
			}

			pairKeys.add(`${Math.min(firstId, secondId)}:${Math.max(firstId, secondId)}`)
		}
	}

	for(let pairKey of [...pairKeys].sort()){
		let [firstId, secondId] = pairKey.split(`:`).map(Number)
		let firstAncestors = findBloodAncestors(parentMap, firstId, sharedAncestryMaximumGenerations)
		let secondAncestors = findBloodAncestors(parentMap, secondId, sharedAncestryMaximumGenerations)
		let sharedIds = [...firstAncestors.keys()].filter((ancestorId) => secondAncestors.has(ancestorId))
		let apexIds = sharedIds.filter((ancestorId) => !sharedIds.some((otherId) => otherId !== ancestorId && getAllAncestors(otherId).has(ancestorId)))

		if(apexIds.length == 0){
			continue
		}

		let closestId = [...apexIds].sort((leftId, rightId) => firstAncestors.get(leftId).generations + secondAncestors.get(leftId).generations - firstAncestors.get(rightId).generations - secondAncestors.get(rightId).generations || leftId - rightId)[0]
		let generations = [firstAncestors.get(closestId).generations, secondAncestors.get(closestId).generations].sort()
		let buildChain = (ancestors, apexId, personId) => {
			let chain = [apexId]

			for(let stepId = apexId; stepId !== personId; ){
				stepId = ancestors.get(stepId).nextId

				chain.push(stepId)
			}

			return chain
		}
		let chains = apexIds.flatMap((apexId) => [buildChain(firstAncestors, apexId, firstId), buildChain(secondAncestors, apexId, secondId)])

		loops.push({
			pairIds : [firstId, secondId],
			apexIds : apexIds,
			chains : chains,
			label : getSharedAncestryLabel(generations[0], generations[1], apexIds.length),
			memberIds : new Set([firstId, secondId, ...chains.flat()])
		})
	}

	return loops
}

function getSharedAncestryLoops() {
	if(!isSharedAncestryShown){
		return []
	}

	sharedAncestryLoops = sharedAncestryLoops ?? findSharedAncestryLoops()

	return sharedAncestryLoops
}

// The overlay is turned on or off from the box in the bar under the picture
function setSharedAncestryShown(isShown) {
	isSharedAncestryShown = isShown === true

	paintConstellation()
}

function buildSharedAncestryToggleHtml() {
	return `<label class="sharedAncestry"><input type="checkbox" id="sharedAncestryToggle" onchange="setSharedAncestryShown(this.checked)"${isSharedAncestryShown ? ` checked` : ``}>Shared ancestry</label>`
}

// The loops in red, the dashed lines are the chains of descent from the shared ancestors down to the two partners, and the solid line is the partner link, drawn last so the marriage tie reads apart from the shared descent, with the same wide line in the colour behind the dots under each, as the chain of the path has
function strokeSharedAncestryLoops(context, layout, loops, colors) {
	let strokeStep = (firstId, secondId) => {
		let firstNode = layout.nodeByPersonId.get(firstId)
		let secondNode = layout.nodeByPersonId.get(secondId)

		if(firstNode && secondNode){
			context.beginPath()
			context.moveTo(Math.round(firstNode.x) + .5, Math.round(firstNode.y) + .5)
			context.lineTo(Math.round(secondNode.x) + .5, Math.round(secondNode.y) + .5)
			context.stroke()
		}
	}

	for(let [outlineWidth, lineWidth] of [[4.5, 2]]){
		for(let isChainPass of [true, false]){
			for(let styleIndex of [0, 1]){
				context.strokeStyle = styleIndex == 0 ? colors.pointedRingOuter : colors.sharedAncestry
				context.lineWidth = styleIndex == 0 ? outlineWidth : lineWidth + (isChainPass ? 0 : .5)
				context.setLineDash(isChainPass ? [7, 4] : [])

				for(let loop of loops){
					if(isChainPass){
						for(let chain of loop.chains){
							for(let stepIndex = 1; stepIndex < chain.length; stepIndex++){
								strokeStep(chain[stepIndex - 1], chain[stepIndex])
							}
						}
					} else {
						strokeStep(loop.pairIds[0], loop.pairIds[1])
					}
				}
			}
		}
	}

	context.setLineDash([])
}

// Crisp red rings on the two partners and on the shared ancestors, the ancestors have a second, wider ring, because they are the top of the loop
function strokeSharedAncestryRings(context, layout, loops, colors) {
	let ringIds = new Map()

	for(let loop of loops){
		for(let personId of loop.pairIds){
			ringIds.set(personId, ringIds.get(personId) ?? false)
		}

		for(let apexId of loop.apexIds){
			ringIds.set(apexId, true)
		}
	}

	for(let [personId, isApex] of ringIds){
		let node = layout.nodeByPersonId.get(personId)

		if(!node){
			continue
		}

		context.lineWidth = 2
		context.strokeStyle = colors.sharedAncestry
		context.beginPath()
		context.arc(node.x, node.y, constellationDotRadiusPixels + 4.5, 0, Math.PI * 2)
		context.stroke()

		if(isApex){
			context.lineWidth = 1.5
			context.beginPath()
			context.arc(node.x, node.y, constellationDotRadiusPixels + 8, 0, Math.PI * 2)
			context.stroke()
		}
	}
}

// The line of the strip about the overlay, when it is on, nothing found says so, with nobody chosen it counts the pairs, and for a person who is in a loop it says who the pair is, how they are related and who the shared ancestors are, in a neutral voice
function buildSharedAncestryStripHtml(displayedPath) {
	if(!isSharedAncestryShown){
		return ``
	}

	let loops = getSharedAncestryLoops()

	if(loops.length == 0){
		return `<span class="shared">Shared ancestry: no partners with close shared blood ancestry were found, as far as second cousins</span>`
	}

	let personId = displayedPath ? displayedPath.targetId : null
	let ownLoops = personId === null ? [] : loops.filter((loop) => loop.memberIds.has(personId))

	if(ownLoops.length == 0){
		return displayedPath ? `` : `<span class="shared">Shared ancestry: ${loops.length} ${loops.length == 1 ? `pair of partners shares` : `pairs of partners share`} close blood ancestry, point at one of them to see how</span>`
	}

	return ownLoops.slice(0, 3).map((loop) => `<span class="shared">Shared ancestry: ${buildConstellationPathStepHtml(loop.pairIds[0], ``)} and ${buildConstellationPathStepHtml(loop.pairIds[1], ``)} are ${escapeHtml(loop.label)}, ${loop.apexIds.length == 1 ? `shared ancestor` : `shared ancestors`} ${loop.apexIds.map((apexId) => buildConstellationPathStepHtml(apexId, ``)).join(` and `)}</span>`).join(``) + (ownLoops.length > 3 ? `<span class="shared">and ${ownLoops.length - 3} more</span>` : ``)
}

// The person that the picture and the strip are about, the person under the pointer, on a dot or on a row of the list, is looked at for as long as the pointer is there, and when the pointer is on nobody the locked person is, so looking at somebody else never loses the lock
function getDisplayedConstellationTargetId() {
	let targetId = hoveredConstellationPersonId ?? directoryHighlight?.personId ?? lockedConstellationPersonId

	return targetId !== null && persons[targetId] ? targetId : null
}

// What is drawn for the target, the chain from the person on screen to the target, with null for ids when nothing links them, the person on screen is the start, and with nobody on screen there is no start and nothing to link
function getDisplayedConstellationPath() {
	let targetId = getDisplayedConstellationTargetId()
	let startId = activeHistory.at(-1)

	if(targetId === null){
		return null
	}

	return {
		targetId : targetId,
		startId : persons[startId] ? startId : null,
		ids : persons[startId] ? findConstellationPath(startId, targetId) : null
	}
}

// The rows of the list of the locked person, every row of the person, also the one under a birth name, are marked
function syncLockedDirectoryRows() {
	for(let rowElement of document.querySelectorAll(`#directory .groups .person`)){
		rowElement.classList.toggle(`locked`, lockedConstellationPersonId !== null && Number(rowElement.dataset.personId) === lockedConstellationPersonId)
	}
}

// The picture scrolls sideways only as far as it takes for the locked dot to be in view, with some room beside it, and not at all when it already is
function scrollConstellationToPerson(personId) {
	let node = constellationLayout?.nodeByPersonId.get(personId)
	let scrollerElement = document.querySelector(`#directory > .constellation > .scroller`)

	if(!node || !scrollerElement){
		return
	}

	let marginPixels = 48
	let visibleLeft = scrollerElement.scrollLeft + constellationAxisWidthPixels
	let visibleRight = scrollerElement.scrollLeft + scrollerElement.clientWidth
	let targetLeft = null

	if(node.x - marginPixels < visibleLeft){
		targetLeft = node.x - marginPixels - constellationAxisWidthPixels
	} else if(node.x + marginPixels > visibleRight){
		targetLeft = node.x + marginPixels - scrollerElement.clientWidth
	}

	if(targetLeft !== null){
		scrollerElement.scrollTo({
			behavior : `smooth`,
			left : Math.max(0, targetLeft)
		})
	}
}

function releaseConstellationLock() {
	if(lockedConstellationPersonId === null){
		return
	}

	lockedConstellationPersonId = null

	syncLockedDirectoryRows()
	paintConstellation()
}

// One click on a person locks them, a second click on the person who is locked closes the directory and opens them, this is the same for a dot, a row of the list, a row under a birth name, and a name in the strip
function handleConstellationPersonClick(personId) {
	personId = Number(personId)

	if(!persons[personId]){
		return
	}

	if(lockedConstellationPersonId === personId){
		viewPerson(personId)

		return
	}

	lockedConstellationPersonId = personId

	syncLockedDirectoryRows()
	scrollConstellationToPerson(personId)
	paintConstellation()
}

// Two people who are partners, by a link that holds, written on either of them
function isConstellationPartnerStep(firstId, secondId) {
	return [[firstId, secondId], [secondId, firstId]].some(([ownerId, otherId]) => {
		let entry = persons[ownerId]?.relations?.partners?.find((candidateEntry) => Number(candidateEntry.personId) === otherId)

		return entry !== undefined && isConstellationPathEntryActive(entry)
	})
}

// One person in the strip, with the name as the list of the directory writes it and the years muted, the person who is locked is underlined by the style
function buildConstellationPathStepHtml(personId, positionClass) {
	let person = persons[personId]
	let lifespanText = typeof getLifespanCueText == `function` ? getLifespanCueText(person) : ``

	return `<span class="step ${positionClass}${personId === lockedConstellationPersonId ? ` locked` : ``}" onclick="handleConstellationPersonClick(${personId})">${buildNameHtml(getPreferredName(person), true)}${lifespanText == `` ? `` : ` <span class="lifespan">(${escapeHtml(lifespanText)})</span>`}</span>`
}

// The strip under the picture, the chain of people with an arrow between two of them, when nobody is chosen a quiet line that says what to do, and when nothing links the person to the person on screen, that in words
function buildConstellationPathHtml(displayedPath) {
	if(!displayedPath){
		return `<span class="idle">Point at a person, or click one, to see how they are linked to the person on screen</span>`
	}

	let clearHtml = lockedConstellationPersonId === null ? `` : `<span class="clearLock" onclick="releaseConstellationLock()">Clear \u00d7</span>`

	if(displayedPath.startId === null){
		return `${buildConstellationPathStepHtml(displayedPath.targetId, `end`)}<span class="note">No person is on screen to link them to</span>${clearHtml}`
	}

	if(displayedPath.ids === null){
		return `${buildConstellationPathStepHtml(displayedPath.targetId, `end`)}<span class="note">No relational connection to ${escapeHtml(getNameLabel(persons[displayedPath.startId]))}</span>${clearHtml}`
	}

	if(displayedPath.ids.length == 1){
		return `${buildConstellationPathStepHtml(displayedPath.targetId, `start`)}<span class="note">This is the person on screen</span>${clearHtml}`
	}

	let lastIndex = displayedPath.ids.length - 1

	return `${displayedPath.ids.map((personId, index) => buildConstellationPathStepHtml(personId, index == 0 ? `start` : index == lastIndex ? `end` : `middle`))
		.map((stepHtml, index, stepsHtml) => index == stepsHtml.length - 1 ? stepHtml : `${stepHtml}${isConstellationPartnerStep(displayedPath.ids[index], displayedPath.ids[index + 1]) ? `<span class="arrow partner" title="Partners">\u2194</span>` : `<span class="arrow">\u2192</span>`}`)
		.join(``)}${clearHtml}`
}

// The strip has a fixed height of three lines, whatever it says, so the list under it never moves when the path changes, a longer path scrolls inside the strip, and the strip is written again only when what it says changed, so a step under the pointer is not replaced while the pointer is on it
function updateConstellationPathStrip(displayedPath) {
	let stripElement = document.getElementById(`constellationPath`)

	if(!stripElement){
		return
	}

	let stripHtml = `${buildConstellationPathHtml(displayedPath)}${buildSharedAncestryStripHtml(displayedPath)}`

	if(stripHtml !== constellationPathStripHtml){
		stripElement.innerHTML = stripHtml
		stripElement.scrollTop = 0
		constellationPathStripHtml = stripHtml
	}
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
	let colors = getConstellationColors()

	context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
	context.clearRect(0, 0, widthPixels, constellationHeightPixels)
	context.font = `10px sans-serif`
	context.textBaseline = `middle`

	// The lines of the years run the whole width behind the dots, the years themselves are drawn in the strip at the left, which does not scroll
	if(layout.hasDatedTrees){
		let yearStep = getConstellationYearStep(layout.maxYear - layout.minYear)

		context.lineWidth = 1
		context.strokeStyle = colors.yearLine

		for(let year = Math.ceil(layout.minYear / yearStep) * yearStep; year <= layout.maxYear; year += yearStep){
			let lineHeight = Math.round(layout.getYearHeight(year)) + .5

			context.beginPath()
			context.moveTo(0, lineHeight)
			context.lineTo(widthPixels, lineHeight)
			context.stroke()
		}
	}

	if(layout.hasUndatedTrees){
		context.fillStyle = colors.undatedBand
		context.fillRect(0, layout.bandTop, widthPixels, layout.bandBottom - layout.bandTop)
	}

	// While a row is highlighted the lines fade back, except the ones between two people of the family name, which are drawn stronger, so the lineage shows through the generations
	let highlightMemberIds = directoryHighlight && directoryHighlight.memberIds.size > 0 ? directoryHighlight.memberIds : null

	// While a person is under the pointer only the person and their direct relations keep their dots, and the lines between them are drawn crisp, every other line fades
	let hoverCluster = hoveredConstellationPersonId !== null && hoveredConstellationIndex !== null ? layout.clusters[hoveredConstellationIndex] ?? null : null
	let focusIds = hoverCluster && hoverCluster.nodeById.has(hoveredConstellationPersonId) ? getConstellationDirectRelationIds(layout, hoveredConstellationPersonId) : null

	// While a person is chosen and there is a person on screen the chain between them is what is drawn, the people of the chain keep their dots, every other dot and line fades back, and the direct relations of the person under the pointer are not drawn then, because they would be taken for the chain
	let displayedPath = getDisplayedConstellationPath()
	let isPathMode = displayedPath !== null && displayedPath.startId !== null
	let pathIdSet = new Set(isPathMode ? (displayedPath.ids ?? [displayedPath.startId, displayedPath.targetId]) : [])

	// While the overlay of the shared ancestry is on and has found pairs, every other dot and line fades back too, and the loops are drawn over the faded lines and under the chain of the path
	let sharedLoops = getSharedAncestryLoops()
	let isSharedMode = sharedLoops.length > 0
	let loopIdSet = new Set(sharedLoops.flatMap((loop) => [...loop.memberIds]))

	if(isPathMode || isSharedMode){
		focusIds = null

		if(highlightMemberIds){
			strokeConstellationLinks(context, layout, colors.fadedLine, 1, (firstId, secondId) => !(highlightMemberIds.has(firstId) && highlightMemberIds.has(secondId)))
			strokeConstellationLinks(context, layout, colors.linkedFamilyLine, 1, (firstId, secondId) => highlightMemberIds.has(firstId) && highlightMemberIds.has(secondId))
		} else {
			strokeConstellationLinks(context, layout, colors.unrelatedLine, 1, () => true)
		}

		if(isSharedMode){
			strokeSharedAncestryLoops(context, layout, sharedLoops, colors)
		}

		// The chain is drawn over everything, a wide line in the colour behind the dots under a narrower crisp one, so it stands out from every line next to it
		if(isPathMode && displayedPath.ids){
			strokeConstellationPath(context, layout, displayedPath.ids, colors.pointedRingOuter, 5)
			strokeConstellationPath(context, layout, displayedPath.ids, colors.focusLine, 2.5)
		}
	} else if(focusIds){
		strokeConstellationLinks(context, layout, colors.unrelatedLine, 1, (firstId, secondId) => !(focusIds.has(firstId) && focusIds.has(secondId)))
		strokeConstellationLinks(context, layout, colors.focusLine, 1.5, (firstId, secondId) => focusIds.has(firstId) && focusIds.has(secondId))
	} else if(highlightMemberIds){
		strokeConstellationLinks(context, layout, colors.fadedLine, 1, (firstId, secondId) => !(highlightMemberIds.has(firstId) && highlightMemberIds.has(secondId)))
		strokeConstellationLinks(context, layout, colors.linkedFamilyLine, 1, (firstId, secondId) => highlightMemberIds.has(firstId) && highlightMemberIds.has(secondId))
	} else {
		strokeConstellationLinks(context, layout, colors.plainLine, 1, () => true)
	}

	let activeMemberIds = getActiveConstellationMemberIds()

	layout.clusters.forEach((cluster, clusterIndex) => {
		let isSelected = activeMemberIds !== null && activeMemberIds.has(cluster.rootId)
		let isHovered = clusterIndex === hoveredConstellationIndex

		if(!isSelected && !isHovered){
			return
		}

		traceConstellationHalo(context, cluster.bounds)

		context.fillStyle = isSelected ? colors.selectedHaloFill : `rgba(${colors.hoverHaloRgb}, ${.28 * constellationHoverProgress})`
		context.fill()
		context.lineWidth = 1.5
		context.strokeStyle = isSelected ? colors.selectedHaloStroke : `rgba(${colors.hoverHaloStrokeRgb}, ${.6 * constellationHoverProgress})`
		context.stroke()
	})

	// The circle around the whole family name is dashed and blue, the blue of the links of the page, so it is not taken for the grey halo of a tree, it is only drawn when two or more people share the name, because with one person the ring of that person already says it all
	let highlightedNodes = highlightMemberIds ? [...highlightMemberIds].map((personId) => layout.nodeByPersonId.get(personId)).filter((node) => node) : []

	if(highlightedNodes.length >= 2){
		let familyCircle = findConstellationEnclosingCircle(highlightedNodes)

		context.beginPath()
		context.arc(familyCircle.x, familyCircle.y, familyCircle.radius + constellationDotRadiusPixels + constellationFamilyCirclePaddingPixels, 0, Math.PI * 2)
		context.fillStyle = colors.familyFill
		context.fill()
		context.lineWidth = 1.5
		context.setLineDash([5, 4])
		context.strokeStyle = colors.familyStroke
		context.stroke()
		context.setLineDash([])
	}

	let activePersonId = activeHistory.at(-1)

	for(let cluster of layout.clusters){
		for(let node of cluster.nodes){
			let isFamilyMember = highlightMemberIds !== null && highlightMemberIds.has(node.personId)
			let isOnPath = pathIdSet.has(node.personId)
			let isInLoop = loopIdSet.has(node.personId)
			let isDimmed = directoryHighlight !== null && highlightMemberIds !== null && !isFamilyMember && node.personId !== directoryHighlight.personId && !isOnPath && !isInLoop

			let isDirectRelation = focusIds !== null && node.personId !== hoveredConstellationPersonId && focusIds.has(node.personId)
			let hoverFactor = isPathMode || isSharedMode ? (isOnPath || isInLoop || isFamilyMember ? 1 : constellationUnrelatedFadeFactor) : !focusIds || focusIds.has(node.personId) ? 1 : constellationUnrelatedFadeFactor

			// A person of the chain is at full strength, also when the year of the dot is only a guess
			context.globalAlpha = isOnPath || isInLoop ? 1 : (isDimmed ? .2 : node.isEstimated ? .5 : 1) * hoverFactor
			context.fillStyle = colors.genderColors[node.genderValue] ?? colors.genderColors.unknown

			// In the dark theme a dot glows a little in its own colour
			if(colors.dotGlowPixels > 0){
				context.save()
				context.shadowBlur = colors.dotGlowPixels
				context.shadowColor = context.fillStyle
			}

			context.beginPath()
			context.arc(node.x, node.y, constellationDotRadiusPixels, 0, Math.PI * 2)
			context.fill()

			if(colors.dotGlowPixels > 0){
				context.restore()
			}

			context.globalAlpha = 1

			if(isFamilyMember){
				context.save()
				context.shadowBlur = 7
				context.shadowColor = colors.familyGlow
				context.lineWidth = 1.5
				context.strokeStyle = colors.familyRing
				context.beginPath()
				context.arc(node.x, node.y, constellationDotRadiusPixels + 2.5, 0, Math.PI * 2)
				context.stroke()
				context.restore()
			}

			if(isDirectRelation){
				context.lineWidth = 1.5
				context.strokeStyle = colors.relationRing
				context.beginPath()
				context.arc(node.x, node.y, constellationDotRadiusPixels + 3, 0, Math.PI * 2)
				context.stroke()
			}

			// The people between the two ends of the chain have the blue ring of the page, a little wider than the ring of a relation
			if(isOnPath && displayedPath.ids && node.personId !== displayedPath.startId && node.personId !== displayedPath.targetId){
				context.lineWidth = 2
				context.strokeStyle = colors.relationRing
				context.beginPath()
				context.arc(node.x, node.y, constellationDotRadiusPixels + 3.5, 0, Math.PI * 2)
				context.stroke()
			}

			if(node.personId === activePersonId){
				context.lineWidth = isPathMode ? 2.5 : 1.5
				context.strokeStyle = colors.activeRing
				context.beginPath()
				context.arc(node.x, node.y, constellationDotRadiusPixels + 3.5, 0, Math.PI * 2)
				context.stroke()
			}
		}
	}

	if(isSharedMode){
		strokeSharedAncestryRings(context, layout, sharedLoops, colors)
	}

	// The ring of the person of the row is drawn last, a white ring under a black one, so it stands out from every dot and ring around it
	let highlightedNode = directoryHighlight ? layout.nodeByPersonId.get(directoryHighlight.personId) : null

	if(highlightedNode){
		context.beginPath()
		context.arc(highlightedNode.x, highlightedNode.y, constellationDotRadiusPixels + 6, 0, Math.PI * 2)
		context.lineWidth = 4
		context.strokeStyle = colors.pointedRingOuter
		context.stroke()
		context.lineWidth = 2
		context.strokeStyle = colors.pointedRingInner
		context.stroke()
	}

	// The person that is locked, and nobody else is under the pointer, has the ring and the label of a person under the pointer, so the target stays marked and named while the pointer is elsewhere, when the pointer is on somebody else the locked person keeps a dashed blue ring, so it is not lost
	let lockedNode = lockedConstellationPersonId === null ? null : layout.nodeByPersonId.get(lockedConstellationPersonId) ?? null
	let hoveredNode = hoverCluster ? hoverCluster.nodeById.get(hoveredConstellationPersonId) : null

	// In a chain the person on screen is named too, so both ends of the chain have their name on the picture
	let startNode = isPathMode && displayedPath.startId !== displayedPath.targetId ? layout.nodeByPersonId.get(displayedPath.startId) ?? null : null

	if(startNode && startNode !== hoveredNode){
		drawConstellationLabel(context, startNode, widthPixels)
	}

	if(isPathMode && highlightedNode && highlightedNode !== startNode){
		drawConstellationLabel(context, highlightedNode, widthPixels)
	}

	if(lockedNode && !hoveredNode && !highlightedNode){
		context.beginPath()
		context.arc(lockedNode.x, lockedNode.y, constellationDotRadiusPixels + 6, 0, Math.PI * 2)
		context.lineWidth = 4
		context.strokeStyle = colors.pointedRingOuter
		context.stroke()
		context.lineWidth = 2
		context.strokeStyle = colors.pointedRingInner
		context.stroke()

		drawConstellationLabel(context, lockedNode, widthPixels)
	} else if(lockedNode && lockedNode !== hoveredNode && lockedNode !== highlightedNode){
		context.beginPath()
		context.arc(lockedNode.x, lockedNode.y, constellationDotRadiusPixels + 7, 0, Math.PI * 2)
		context.lineWidth = 1.5
		context.setLineDash([3, 3])
		context.strokeStyle = colors.relationRing
		context.stroke()
		context.setLineDash([])
	}

	// The person under the pointer gets a ring of their own, a white ring under a black one, so it stands out from the rings of the active person and of the family, and a small label that says who it is, so the person can be sure before opening them
	let pointedNode = hoverCluster ? hoverCluster.nodeById.get(hoveredConstellationPersonId) : null

	if(pointedNode){
		context.beginPath()
		context.arc(pointedNode.x, pointedNode.y, constellationDotRadiusPixels + 5, 0, Math.PI * 2)
		context.lineWidth = 4
		context.strokeStyle = colors.pointedRingOuter
		context.stroke()
		context.lineWidth = 2
		context.strokeStyle = colors.pointedRingInner
		context.stroke()

		drawConstellationLabel(context, pointedNode, widthPixels)
	}

	paintConstellationAxis(layout, pixelRatio)
	updateConstellationPathStrip(displayedPath)
}

// Strokes the links that the test says yes to, one color and one width, tree by tree, the links between two partners are dotted and every other link is solid
function strokeConstellationLinks(context, layout, strokeStyle, lineWidth, shouldDraw) {
	context.strokeStyle = strokeStyle
	context.lineWidth = lineWidth

	for(let isPartnerPass of [false, true]){
		context.lineCap = isPartnerPass ? `round` : `butt`
		context.setLineDash(isPartnerPass ? [.5, 3.5] : [])

		for(let cluster of layout.clusters){
			let hasLink = false

			context.beginPath()

			for(let [firstId, secondId] of cluster.links){
				if(isConstellationPartnerPair(layout, firstId, secondId) !== isPartnerPass || !shouldDraw(firstId, secondId)){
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

	context.lineCap = `butt`
	context.setLineDash([])
}

function isConstellationPartnerPair(layout, firstId, secondId) {
	return layout.graph?.partners.get(firstId)?.has(secondId) === true
}

// The chain itself, drawn from the people and not from the lines of the picture, because two siblings with a parent in common have no line of their own in the picture, a step between two partners is dotted like the line between partners
function strokeConstellationPath(context, layout, pathIds, strokeStyle, lineWidth) {
	context.strokeStyle = strokeStyle
	context.lineWidth = lineWidth
	context.lineCap = `round`

	for(let stepIndex = 1; stepIndex < pathIds.length; stepIndex++){
		let firstNode = layout.nodeByPersonId.get(pathIds[stepIndex - 1])
		let secondNode = layout.nodeByPersonId.get(pathIds[stepIndex])

		if(!firstNode || !secondNode){
			continue
		}

		context.setLineDash(isConstellationPartnerPair(layout, pathIds[stepIndex - 1], pathIds[stepIndex]) ? [.5, lineWidth * 2.2] : [])
		context.beginPath()
		context.moveTo(Math.round(firstNode.x) + .5, Math.round(firstNode.y) + .5)
		context.lineTo(Math.round(secondNode.x) + .5, Math.round(secondNode.y) + .5)
		context.stroke()
	}

	context.lineCap = `butt`
	context.setLineDash([])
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
	context.fillStyle = getConstellationColors().axisText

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

	let colors = getConstellationColors()

	context.fillStyle = colors.labelFill
	context.fill()
	context.lineWidth = 1
	context.strokeStyle = colors.labelBorder
	context.stroke()

	context.fillStyle = colors.labelName
	context.fillText(nameText, left + paddingPixels, top + heightPixels / 2)

	if(lifespanText != ``){
		context.fillStyle = colors.labelLifespan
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

// Clicking near a dot locks that person and keeps the chain to them drawn, clicking the person who is locked closes the directory and opens them, as it does when a person of the list is clicked twice, a click in a tree where no dot is near filters the directory to that tree and keeps the lock, clicking the tree that is chosen shows everybody again, and a click on the empty space also lets go of the lock, a tap on a phone has no pointer before it, so the dot is looked for at the place of the tap
function handleConstellationClick(event) {
	let position = getConstellationPointerPosition(event)
	let nearest = findConstellationNearestNode(constellationLayout, position.x, position.y)

	if(nearest){
		handleConstellationPersonClick(nearest.node.personId)

		return
	}

	let clusterIndex = findConstellationClusterIndexAt(constellationLayout, position.x, position.y)
	let activeMemberIds = getActiveConstellationMemberIds()

	if(clusterIndex == -1){
		releaseConstellationLock()
	}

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
		return `<span class="hint">${layout.treeCount} ${layout.treeCount == 1 ? `family tree` : `family trees`}${layout.loneCount > 0 ? `, ${layout.loneCount} unconnected` : ``} \u00b7 height is year of birth, lighter dots are estimated \u00b7 point at a dot to see how they are linked to the person on screen, click once to lock them and again to open them, click in a tree to show only its people</span>`
	}

	let namedId = [...activeMemberIds].sort((firstId, secondId) => (getConstellationKnownYear(firstId) ?? Infinity) - (getConstellationKnownYear(secondId) ?? Infinity) || firstId - secondId)[0]

	return `<span class="filter">Showing the tree of ${escapeHtml(getNameLabel(persons[namedId]))} \u00b7 ${activeMemberIds.size} ${activeMemberIds.size == 1 ? `person` : `people`}</span><span class="clearTree" onclick="showAllConstellationTrees()">Show All Trees \u00d7</span>`
}

// The picture sits under the header, above the groups, a directory with nobody in it has no picture, and a tree that has nobody in it says so where the list would be
let originalRenderDirectoryForConstellation = renderDirectory

// Asking for the chosen tree first drops it when its people are gone, so the status line and the list agree

renderDirectory = () => {
	getActiveConstellationMemberIds()

	// A person who was locked and is gone cannot stay locked
	if(lockedConstellationPersonId !== null && !persons[lockedConstellationPersonId]){
		lockedConstellationPersonId = null
	}

	constellationPathAdjacency = null
	constellationPathStripHtml = null
	sharedAncestryLoops = null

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

	groupsElement.insertAdjacentHTML(`beforebegin`, `<div class="constellation"><div class="scroller"><canvas id="constellationAxis" aria-hidden="true"></canvas><canvas id="constellationCanvas" aria-label="Family constellation, every person is a dot and the height is the year of birth"></canvas></div><div class="path" id="constellationPath"></div><div class="status">${buildSharedAncestryToggleHtml()}${buildConstellationStatusHtml(constellationLayout)}</div></div>`)

	syncLockedDirectoryRows()

	if(groupsElement.children.length == 0){
		groupsElement.insertAdjacentHTML(`beforeend`, `<div class="noMatch">Nobody to show in this family tree.</div>`)
	}

	let canvasElement = document.getElementById(`constellationCanvas`)

	canvasElement.addEventListener(`mousemove`, handleConstellationPointerMove)
	canvasElement.addEventListener(`mouseleave`, () => setHoveredConstellationIndex(null))
	canvasElement.addEventListener(`click`, handleConstellationClick)

	if(isDirectoryOpen()){
		paintConstellation()
	}
}

// Opening the directory from the toolbar shows every tree, and the picture is drawn once the directory is visible, because it is drawn into a hidden element before that
let originalOpenDirectoryForConstellation = openDirectory

openDirectory = () => {
	activeConstellationRootId = null
	lockedConstellationPersonId = null
	isSharedAncestryShown = false

	originalOpenDirectoryForConstellation()
}

let originalSetDirectoryVisibleForConstellation = setDirectoryVisible

setDirectoryVisible = (isVisible) => {
	// A locked person and the overlay of the shared ancestry are only kept while the directory stays open
	lockedConstellationPersonId = null
	isSharedAncestryShown = false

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
	} else if(hoveredDirectoryRowElement && event.target.closest?.(`.alphabetRail`)){
		// The rail of letters is not a row, so pointing at it lets go of the row that was highlighted
		hoveredDirectoryRowElement = null

		syncDirectoryHighlight()
	}
})

directoryElementForConstellation.addEventListener(`mouseout`, (event) => {
	if(!event.relatedTarget?.closest?.(`#directory > .groups`)){
		hoveredDirectoryRowElement = null

		syncDirectoryHighlight()
	}
})

// A click on a row of the list is a click on that person, the first one locks them, the second one opens them, this is caught before the row sees it, so the row does not open the person at once, a row under a birth name is the same person, the keyboard keeps opening the row on Enter as it did
directoryElementForConstellation.addEventListener(`click`, (event) => {
	let rowElement = event.target.closest?.(`.groups .person`)

	if(!rowElement){
		return
	}

	event.stopPropagation()
	handleConstellationPersonClick(rowElement.dataset.personId)
}, true)

// The people of the chosen tree are the only ones kept in the groups, the cross-references under a birth name stay for the same people, and a group that is left with nobody is dropped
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

// The close-up family tree, focusId is the person in the middle, startId is the person whose profile was on screen when the tree was opened so the tree can go back to them, the edges are the lines between two cards that the last render made
let treeState = {
	ancestorRows : 0,
	descendantRows : 0,
	edges : [],
	focusId : null,
	isDirectLineage : false,
	isFirstRender : true,
	startId : null
}

// Every person linked to a person in one role, the links written on their own page and the links that only the other page holds, so a link is found from whichever side it was entered, nobody is listed twice and nobody is linked to themselves
function getTreeLinkedEntries(personId, role) {
	let linkedEntries = []

	let addLinkedEntry = (linkedId, entry) => {
		if(linkedId == null || linkedId === personId || !persons[linkedId] || linkedEntries.some((linkedEntry) => linkedEntry.personId === linkedId)){
			return
		}

		linkedEntries.push({
			personId : linkedId,
			subtype : getPreferredRelationVariant(entry)?.subtype ?? `unknown`,
			variant : getPreferredRelationVariant(entry)
		})
	}

	for(let entry of persons[personId]?.relations?.[role] ?? []){
		addLinkedEntry(entry.personId, entry)
	}

	for(let otherId of Object.keys(persons)){
		let otherEntry = findRelationEntry(persons[otherId], getReciprocalRole(role), personId)

		if(otherEntry){
			addLinkedEntry(Number(otherId), otherEntry)
		}
	}

	return linkedEntries
}

function getTreeGenderValue(personId) {
	return getPreferredGender(persons[personId])?.value ?? `unknown`
}

function getTreeBirthYear(personId) {
	return getPreferredDate(persons[personId], `birth`)?.year ?? null
}

// The years on a card are the span when both are known, b. when only the birth is known and d. when only the death is known, a person with no year at all has an empty line that is not drawn
function getTreeLifespanText(person) {
	let birthYear = getPreferredDate(person, `birth`)?.year ?? null
	let deathYear = getPreferredDate(person, `death`)?.year ?? null

	if(birthYear != null && deathYear != null){
		return `${birthYear}\u2013${deathYear}`
	}

	if(birthYear != null){
		return `b. ${birthYear}`
	}

	return deathYear != null ? `d. ${deathYear}` : ``
}

// Oldest first, and anyone without a year after everyone who has one, the order of the rest is kept
function sortTreeEntriesByYear(entries, getYear) {
	return [...entries].sort((firstEntry, secondEntry) => {
		let firstYear = getYear(firstEntry) ?? Infinity
		let secondYear = getYear(secondEntry) ?? Infinity

		return firstYear === secondYear ? 0 : firstYear < secondYear ? -1 : 1
	})
}

// Fathers on the left and mothers on the right so the paternal and maternal branches always sit the same way round, step parents come after the parents who are not step parents
function sortTreeParentEntries(entries) {
	let getRank = (entry) => (entry.subtype == `step` ? 10 : 0) + (getTreeGenderValue(entry.personId) == `male` ? 0 : getTreeGenderValue(entry.personId) == `female` ? 2 : 1)

	return [...entries].sort((firstEntry, secondEntry) => getRank(firstEntry) - getRank(secondEntry))
}

// The small pill on a card, a step or half link says so in front of the role
function getTreeRolePillText(role, genderValue, subtype) {
	let roleTexts = {
		child : [`Child`],
		grandchild : [`Grandchild`],
		grandparent : [`Grandfather`, `Grandmother`, `Grandparent`],
		greatGrandchild : [`Great-grandchild`],
		greatGrandparent : [`Great-grandfather`, `Great-grandmother`, `Great-grandparent`],
		parent : [`Father`, `Mother`, `Parent`],
		partner : [`Partner`],
		sibling : [`Sibling`]
	}[role]
	let roleText = genderValue == `male` ? roleTexts[0] : genderValue == `female` ? roleTexts[1] ?? roleTexts[0] : roleTexts[roleTexts.length - 1]

	if(subtype == `step` || subtype == `half`){
		return `${subtype == `step` ? `Step` : `Half`} ${roleText.toLowerCase()}`
	}

	return roleText
}

// The line on a partner card that says what the union is and when, such as Married \u00b7 1974 or Separated \u00b7 1974\u20131992, a union of an unknown kind with no year has none
function getTreeUnionBadgeText(variant) {
	if(!variant){
		return ``
	}

	let labelText = variant.subtype == `unknown` ? `` : relationSubtypeLabels[variant.subtype] ?? ``

	return [labelText, getPartnerYearsText(variant)].filter((part) => part != ``).join(` \u00b7 `)
}

// One card, the key is how the lines find it again because the same person can be on the tree twice, a partner is a smaller card, a wing, that is joined to the card of the person that the partner belongs to
function buildTreeCardHtml(layout, personId, config) {
	let person = persons[personId]
	let key = `card${layout.cardCount}`
	let classNames = [`treeCard`, config.isFocus ? `focus` : ``, config.isWing ? `wing` : ``, config.isSeparated ? `separated` : ``].filter((className) => className != ``).join(` `)

	layout.cardCount += 1

	let html = `<div class="${classNames}" data-tree-key="${key}" data-person-id="${personId}" tabindex="0" onclick="clickTreeCard(${personId})" onkeydown="handleTreeCardKey(event, ${personId})"><span class="badge ${escapeHtml(getTreeGenderValue(personId))}"></span><span class="info">${config.badgeText ? `<span class="union">${escapeHtml(config.badgeText)}</span>` : ``}<span class="name">${buildNameHtml(getPreferredName(person), true)}</span><span class="lifespan">${escapeHtml(getTreeLifespanText(person))}</span><span class="rolePill${config.isFocus ? ` focus` : ``}">${escapeHtml(config.pillText)}</span>${config.isFocus ? `<span class="cue">Click again to open profile</span>` : ``}</span></div>`

	return {
		html : html,
		key : key
	}
}

// The people of one direction level by level, parents then their parents for the ancestors, children then their children for the descendants, nobody is on it twice, a step parent is shown as a parent but their own parents are not shown because they are not the focus person's family by blood or by the link entered, every level is a list of entries
function collectTreeLevels(startId, role, maxLevelCount) {
	let levels = []
	let visitedIds = new Set([startId])
	let currentEntries = [{
		personId : startId,
		subtype : `unknown`
	}]

	while(levels.length < maxLevelCount){
		let nextEntries = []

		for(let currentEntry of currentEntries){
			if(role == `parents` && levels.length >= 1 && currentEntry.subtype == `step`){
				continue
			}

			for(let linkedEntry of getTreeLinkedEntries(currentEntry.personId, role)){
				if(visitedIds.has(linkedEntry.personId) || (role == `parents` && levels.length >= 1 && linkedEntry.subtype == `step`)){
					continue
				}

				visitedIds.add(linkedEntry.personId)
				nextEntries.push(linkedEntry)
			}
		}

		if(nextEntries.length == 0){
			break
		}

		levels.push(nextEntries)

		currentEntries = nextEntries
	}

	return levels
}

// The window of 5 divisions that goes up and down the generations around the focus person, the focus person is in the middle when there are two generations on each side, with fewer descendants the focus person moves down so the ancestors fill the divisions above, with fewer ancestors the focus person moves up so the descendants fill the divisions below, a side with nobody keeps one empty division so the page says that nobody is documented there, a family of fewer than 5 generations uses fewer divisions
function getTreeWindow(ancestorCount, descendantCount) {
	let ancestorRows = 0
	let descendantRows = 0

	if(ancestorCount >= 2 && descendantCount >= 2){
		ancestorRows = 2
		descendantRows = 2
	} else if(descendantCount <= 1 && ancestorCount >= 1){
		ancestorRows = ancestorCount
		descendantRows = descendantCount
	} else if(ancestorCount <= 1 && descendantCount >= 1){
		ancestorRows = ancestorCount
		descendantRows = descendantCount
	}

	let hasEmptyAncestorDivision = ancestorRows == 0 && descendantRows > 0
	let hasEmptyDescendantDivision = descendantRows == 0 && ancestorRows > 0

	return {
		ancestorRows : ancestorRows,
		descendantRows : descendantRows,
		hasEmptyAncestorDivision : hasEmptyAncestorDivision,
		hasEmptyDescendantDivision : hasEmptyDescendantDivision,
		rowCount : ancestorRows + descendantRows + 1 + (hasEmptyAncestorDivision ? 1 : 0) + (hasEmptyDescendantDivision ? 1 : 0)
	}
}

// The whole tree as html with the lines to draw, every card is in a cell that is one division high, a person with their partners is one couple of cards in one cell, the ancestors are built upwards from the focus person and the descendants downwards, so the cards of one generation are always in the same division
function buildTreeLayout(focusId) {
	let layout = {
		cardCount : 0,
		edges : []
	}
	let addEdge = (fromKey, toKey) => layout.edges.push({
		fromKey : fromKey,
		kind : `parent`,
		toKey : toKey
	})
	let ancestorLevels = collectTreeLevels(focusId, `parents`, 3)
	let descendantLevels = collectTreeLevels(focusId, `children`, 3)
	let treeWindow = getTreeWindow(ancestorLevels.length, descendantLevels.length)
	// With Direct Lineage Only the brothers and sisters of the person in the middle are left out, the ancestors, the descendants and their partners stay
	let siblingEntries = treeState.isDirectLineage ? [] : sortTreeEntriesByYear(getTreeLinkedEntries(focusId, `siblings`), (entry) => getTreeBirthYear(entry.personId))

	Object.assign(layout, treeWindow)

	// Everybody who has a card of their own, a partner who has one is not drawn a second time as a wing
	let mainIds = new Set([
		focusId,
		...siblingEntries.map((entry) => entry.personId),
		...ancestorLevels.slice(0, treeWindow.ancestorRows).flat().map((entry) => entry.personId),
		...descendantLevels.slice(0, treeWindow.descendantRows).flat().map((entry) => entry.personId)
	])
	let placedIds = new Set([focusId, ...siblingEntries.map((entry) => entry.personId)])
	let usedWingIds = new Set()

	// The partners of a person who get a wing beside them, the partners in the order they began and then the other parents of their children who were never entered as partners
	let getWingEntries = (personId, childEntries) => {
		let wingEntries = sortTreeEntriesByYear(getTreeLinkedEntries(personId, `partners`), (entry) => entry.variant?.date?.year ?? null).filter((entry) => !mainIds.has(entry.personId) && !usedWingIds.has(entry.personId))

		for(let childEntry of childEntries){
			for(let otherParentEntry of getTreeLinkedEntries(childEntry.personId, `parents`)){
				if(otherParentEntry.personId != personId && !mainIds.has(otherParentEntry.personId) && !usedWingIds.has(otherParentEntry.personId) && !wingEntries.some((wingEntry) => wingEntry.personId === otherParentEntry.personId)){
					wingEntries.push({
						isCoParent : true,
						personId : otherParentEntry.personId,
						subtype : `unknown`,
						variant : null
					})
				}
			}
		}

		for(let wingEntry of wingEntries){
			usedWingIds.add(wingEntry.personId)
		}

		return wingEntries
	}

	// A person and the wings of their partners as one couple in one cell
	let buildUnit = (personId, config) => {
		let personCard = buildTreeCardHtml(layout, personId, {
			isFocus : config.isFocus === true,
			pillText : config.pillText
		})
		let wingKeys = {}
		let wingHtml = getWingEntries(personId, config.childEntries ?? []).map((wingEntry) => {
			let wingCard = buildTreeCardHtml(layout, wingEntry.personId, {
				badgeText : getTreeUnionBadgeText(wingEntry.variant),
				isSeparated : wingEntry.subtype == `separated`,
				isWing : true,
				pillText : wingEntry.isCoParent ? `Other parent` : getTreeRolePillText(`partner`, getTreeGenderValue(wingEntry.personId), wingEntry.subtype)
			})

			wingKeys[wingEntry.personId] = wingCard.key

			return wingCard.html
		}).join(``)

		return {
			cellHtml : `<div class="treeCell"><div class="treeCouple">${personCard.html}${wingHtml}</div></div>`,
			personKey : personCard.key,
			wingKeys : wingKeys
		}
	}

	// A person with their children under them, and their children's children, as far as the window goes, a child hangs from the wing of their other parent when that parent has one and from the person otherwise
	let descendantRoles = [`child`, `grandchild`, `greatGrandchild`]
	let buildDescendantNode = (personId, level, pillText, isFocus) => {
		let childEntries = level < treeWindow.descendantRows ? sortTreeEntriesByYear(getTreeLinkedEntries(personId, `children`).filter((entry) => !placedIds.has(entry.personId)), (entry) => getTreeBirthYear(entry.personId)) : []

		for(let childEntry of childEntries){
			placedIds.add(childEntry.personId)
		}

		let unit = buildUnit(personId, {
			childEntries : childEntries,
			isFocus : isFocus,
			pillText : pillText
		})
		let childNodes = childEntries.map((childEntry) => ({
			childEntry : childEntry,
			node : buildDescendantNode(childEntry.personId, level + 1, getTreeRolePillText(descendantRoles[level], getTreeGenderValue(childEntry.personId), childEntry.subtype), false)
		}))

		for(let childNode of childNodes){
			let otherParentId = getTreeLinkedEntries(childNode.childEntry.personId, `parents`).map((entry) => entry.personId).find((parentId) => unit.wingKeys[parentId])

			addEdge(otherParentId != null ? unit.wingKeys[otherParentId] : unit.personKey, childNode.node.personKey)
		}

		return {
			html : `<div class="treeNode">${unit.cellHtml}${childNodes.length > 0 ? `<div class="treeRow">${childNodes.map((childNode) => childNode.node.html).join(``)}</div>` : ``}</div>`,
			personKey : unit.personKey
		}
	}

	// A person with their own parents above them, as far as the window goes, the grandparents say whose side they are on
	let ancestorRoles = [`parent`, `grandparent`, `greatGrandparent`]
	let buildAncestorGroup = (personId, level, subtype, sideText) => {
		placedIds.add(personId)

		let parentEntries = level < treeWindow.ancestorRows && subtype != `step` ? sortTreeParentEntries(getTreeLinkedEntries(personId, `parents`).filter((entry) => !placedIds.has(entry.personId) && entry.subtype != `step`)) : []
		let genderValue = getTreeGenderValue(personId)
		let rolePillText = getTreeRolePillText(ancestorRoles[level - 1], genderValue, subtype)
		let unit = buildUnit(personId, {
			pillText : level == 2 && sideText != `` ? `${sideText} ${rolePillText.toLowerCase()}` : rolePillText
		})
		let parentGroups = parentEntries.map((parentEntry) => buildAncestorGroup(parentEntry.personId, level + 1, parentEntry.subtype, level == 1 ? (genderValue == `male` ? `Paternal` : genderValue == `female` ? `Maternal` : ``) : sideText))

		for(let parentGroup of parentGroups){
			addEdge(parentGroup.personKey, unit.personKey)
		}

		return {
			html : `<div class="treeGroup">${parentGroups.length > 0 ? `<div class="treeRow">${parentGroups.map((parentGroup) => parentGroup.html).join(``)}</div>` : ``}${unit.cellHtml}</div>`,
			personKey : unit.personKey
		}
	}

	let rootGroups = treeWindow.ancestorRows >= 1 ? sortTreeParentEntries(getTreeLinkedEntries(focusId, `parents`)).map((parentEntry) => buildAncestorGroup(parentEntry.personId, 1, parentEntry.subtype, ``)) : []

	// The focus person with the older siblings to the left and the younger ones to the right, a sibling with no birth year goes to the right, the descendants of the focus person hang under the focus person
	let focusYear = getTreeBirthYear(focusId)
	let isOlderSibling = (entry) => getTreeBirthYear(entry.personId) != null && (focusYear == null || getTreeBirthYear(entry.personId) <= focusYear)
	let buildSiblingUnit = (siblingEntry) => ({
		...buildUnit(siblingEntry.personId, {
			pillText : getTreeRolePillText(`sibling`, getTreeGenderValue(siblingEntry.personId), siblingEntry.subtype)
		}),
		personId : siblingEntry.personId
	})
	let olderSiblingUnits = siblingEntries.filter(isOlderSibling).map(buildSiblingUnit)
	let focusNode = buildDescendantNode(focusId, 0, `Focus`, true)
	let youngerSiblingUnits = siblingEntries.filter((entry) => !isOlderSibling(entry)).map(buildSiblingUnit)
	let rootGroupIds = sortTreeParentEntries(getTreeLinkedEntries(focusId, `parents`)).map((entry) => entry.personId)
	let rowUnits = [...olderSiblingUnits, {
		personId : focusId,
		personKey : focusNode.personKey
	}, ...youngerSiblingUnits]

	for(let rowUnit of rowUnits){
		let parentIds = getTreeLinkedEntries(rowUnit.personId, `parents`).map((entry) => entry.personId)

		rootGroups.forEach((rootGroup, index) => {
			if(parentIds.includes(rootGroupIds[index])){
				addEdge(rootGroup.personKey, rowUnit.personKey)
			}
		})
	}

	layout.html = [
		layout.hasEmptyAncestorDivision ? `<div class="treeEmptyDivision">No ancestors documented</div>` : ``,
		rootGroups.length > 0 ? `<div class="treeRow ancestors">${rootGroups.map((rootGroup) => rootGroup.html).join(``)}</div>` : ``,
		`<div class="treeRow focusRow">${olderSiblingUnits.map((unit) => unit.cellHtml).join(``)}${focusNode.html}${youngerSiblingUnits.map((unit) => unit.cellHtml).join(``)}</div>`,
		layout.hasEmptyDescendantDivision ? `<div class="treeEmptyDivision">No descendants documented</div>` : ``
	].join(``)

	return layout
}

// Where an element is inside the canvas, read from the offsets and not from the screen so the opening animation of the dialog, which scales it, cannot put the lines in the wrong place
function getTreeCardBox(cardElement, canvasElement) {
	let box = {
		height : cardElement.offsetHeight,
		left : 0,
		top : 0,
		width : cardElement.offsetWidth
	}
	let walkedElement = cardElement

	while(walkedElement && walkedElement !== canvasElement){
		box.left += walkedElement.offsetLeft
		box.top += walkedElement.offsetTop
		walkedElement = walkedElement.offsetParent
	}

	return box
}

// The lines are stems that go down from the bottom of a card, turn on the edge between the two divisions, and go down into the top of the card below, so every line between the same two divisions turns at the same height and joins into one bar, a line from a wing starts at the wing, and the corners are rounded
function drawTreeLines() {
	let canvasElement = document.getElementById(`treeCanvas`)
	let linesElement = document.getElementById(`treeLines`)

	if(!canvasElement || !linesElement){
		return
	}

	let boxes = {}

	for(let cardElement of canvasElement.querySelectorAll(`.treeCard[data-tree-key]`)){
		boxes[cardElement.dataset.treeKey] = {
			card : getTreeCardBox(cardElement, canvasElement),
			cell : getTreeCardBox(cardElement.closest(`.treeCell`), canvasElement)
		}
	}

	linesElement.setAttribute(`width`, canvasElement.offsetWidth)
	linesElement.setAttribute(`height`, canvasElement.offsetHeight)

	linesElement.innerHTML = treeState.edges.map((edge) => {
		let fromBox = boxes[edge.fromKey]
		let toBox = boxes[edge.toKey]

		if(!fromBox || !toBox){
			return ``
		}

		let startX = fromBox.card.left + fromBox.card.width / 2
		let startY = fromBox.card.top + fromBox.card.height
		let endX = toBox.card.left + toBox.card.width / 2
		let endY = toBox.card.top
		let middleY = toBox.cell.top
		let direction = endX > startX ? 1 : -1
		let radius = Math.max(Math.min(10, Math.abs(endX - startX) / 2, (middleY - startY) / 2, (endY - middleY) / 2), 0)
		let pathText = startX == endX ? `M ${startX} ${startY} V ${endY}` : `M ${startX} ${startY} V ${middleY - radius} Q ${startX} ${middleY} ${startX + direction * radius} ${middleY} H ${endX - direction * radius} Q ${endX} ${middleY} ${endX} ${middleY + radius} V ${endY}`

		return `<path class="${edge.kind}" d="${pathText}"></path>`
	}).join(``)
}

// The focus card is brought into the middle of the view, across and a little above the middle down, smoothly when the tree is re-centred, at once when it was just opened
function scrollTreeToFocus() {
	let viewportElement = document.getElementById(`treeViewport`)
	let canvasElement = document.getElementById(`treeCanvas`)
	let focusElement = canvasElement.querySelector(`.treeCard.focus`)

	if(!focusElement){
		return
	}

	let box = getTreeCardBox(focusElement, canvasElement)

	viewportElement.scrollTo({
		behavior : treeState.isFirstRender ? `auto` : `smooth`,
		left : Math.max(box.left + box.width / 2 - viewportElement.clientWidth / 2, 0),
		top : Math.max(box.top + box.height / 2 - viewportElement.clientHeight / 2, 0)
	})

	treeState.isFirstRender = false
}

// The cue that says there is more tree than fits, with an arrow for each way that there is more, it goes away when the whole tree is in view
function updateTreeScrollHint() {
	let viewportElement = document.getElementById(`treeViewport`)
	let hintElement = document.getElementById(`treeScrollHint`)
	let arrowTexts = []

	if(viewportElement.scrollTop > 4){
		arrowTexts.push(`\u2191`)
	}

	if(viewportElement.scrollTop + viewportElement.clientHeight < viewportElement.scrollHeight - 4){
		arrowTexts.push(`\u2193`)
	}

	if(viewportElement.scrollLeft > 4){
		arrowTexts.push(`\u2190`)
	}

	if(viewportElement.scrollLeft + viewportElement.clientWidth < viewportElement.scrollWidth - 4){
		arrowTexts.push(`\u2192`)
	}

	hintElement.hidden = arrowTexts.length == 0
	hintElement.textContent = `Scroll for more ${arrowTexts.join(` `)}`
}

// Five divisions share the height of the view evenly, a division is never lower than a card with its spacing, a view that is too low for that scrolls, and the height is in a variable that every cell uses
function updateTreeDivisionHeight() {
	let viewportElement = document.getElementById(`treeViewport`)
	let canvasElement = document.getElementById(`treeCanvas`)
	let emPixels = parseFloat(getComputedStyle(canvasElement).fontSize)
	let divisionHeightPixels = Math.max(Math.floor((viewportElement.clientHeight - emPixels * 2) / 5), Math.ceil(emPixels * 9.5))

	canvasElement.style.setProperty(`--divisionHeight`, `${divisionHeightPixels}px`)
}

function renderTree(shouldScroll = true) {
	let canvasElement = document.getElementById(`treeCanvas`)
	let focusPerson = persons[treeState.focusId]

	document.getElementById(`treeTitle`).textContent = focusPerson ? `Family tree \u00b7 ${getNameLabel(focusPerson)}` : `Family tree`
	document.getElementById(`treeResetButton`).hidden = treeState.focusId === treeState.startId

	if(!focusPerson){
		treeState.edges = []
		canvasElement.innerHTML = `<div class="treeEmpty">No profile is open. Open a person from the Directory or the search, then open the tree again.</div>`
		updateTreeScrollHint()

		return
	}

	updateTreeDivisionHeight()

	let layout = buildTreeLayout(treeState.focusId)

	treeState.edges = layout.edges
	treeState.ancestorRows = layout.ancestorRows
	treeState.descendantRows = layout.descendantRows
	canvasElement.innerHTML = `<svg class="treeLines" id="treeLines"></svg>${layout.html}`

	drawTreeLines()

	if(shouldScroll){
		scrollTreeToFocus()
	}

	updateTreeScrollHint()
}

function openTreeDialog() {
	let activeId = Number(activeHistory.at(-1))

	treeState.startId = persons[activeId] ? activeId : null
	treeState.focusId = treeState.startId
	treeState.isFirstRender = true

	document.getElementById(`treeDirectLineage`).checked = treeState.isDirectLineage
	document.getElementById(`treeDialog`).showModal()

	renderTree()
}

function closeTreeDialog() {
	clearTreePrint()

	document.getElementById(`treeDialog`).close()
}

function setTreeDirectLineage(isDirectLineage) {
	treeState.isDirectLineage = isDirectLineage

	renderTree()
}

// The tree on paper, the height of the tree decides the size, so the tree is always printed at a size that is easy to read and fits the height of one landscape page, a tree that is wider than a page goes on as many pages as it needs, side by side from the left, and each page ends in a gap between two cards where it can, so a card is not cut in two, the sheets are built from copies of the tree that is on the screen, with a heading and a date on each, the root gets the class treePrint and the page is set to landscape, so the print of the browser prints the sheets and not the dossier of the person, and afterprint takes all of it away again
function printTree() {
	let canvasElement = document.getElementById(`treeCanvas`)
	let focusPerson = persons[treeState.focusId]

	if(!focusPerson || !canvasElement.querySelector(`.treeCard`)){
		return
	}

	// A dossier that is still prepared from an earlier print would hide the sheet and be printed in its place, so it is taken away first, and so is a sheet of an earlier print
	clearPrintDossier()
	clearTreePrint()

	let probeElement = document.createElement(`div`)

	probeElement.style.cssText = `height: 100mm; left: -9999px; position: absolute; visibility: hidden; width: 100mm;`

	document.body.append(probeElement)

	let pixelsPerMillimetre = probeElement.offsetWidth / 100

	probeElement.remove()

	// The part of a landscape A4 or Letter page that is left inside a margin of 10mm, the width and the height of a sheet, and the height under the heading and over the date, a smaller margin can be chosen in the print dialog
	let pageWidthPixels = 255 * pixelsPerMillimetre
	let pageHeightPixels = 184 * pixelsPerMillimetre
	let areaHeightPixels = 154 * pixelsPerMillimetre
	let treeWidthPixels = Math.max(canvasElement.scrollWidth, canvasElement.offsetWidth)
	let treeHeightPixels = Math.max(canvasElement.scrollHeight, canvasElement.offsetHeight)
	let heightScale = Math.min(areaHeightPixels / treeHeightPixels, 1.25)

	// Where the tree is cut, a card is never cut in two, a cut is only made where no card of any row is across it, so only lines of the tree cross from one page to the next, the free places are the gaps between the cards
	let cardBoxes = {}

	for(let cardElement of canvasElement.querySelectorAll(`.treeCard[data-tree-key]`)){
		cardBoxes[cardElement.dataset.treeKey] = getTreeCardBox(cardElement, canvasElement)
	}

	let cardRanges = Object.values(cardBoxes)
		.map((box) => [box.left, box.left + box.width])
		.sort((firstRange, secondRange) => firstRange[0] - secondRange[0])
	let mergedRanges = []

	for(let range of cardRanges){
		let lastRange = mergedRanges.at(-1)

		if(lastRange && range[0] < lastRange[1]){
			lastRange[1] = Math.max(lastRange[1], range[1])
		} else {
			mergedRanges.push([...range])
		}
	}

	// The cut for a page that starts at startPixels and may be sliceWidth wide, the furthest free place that is not too near the start, nothing when there is none
	let findCut = (startPixels, sliceWidth) => {
		let idealPixels = startPixels + sliceWidth
		let bestPixels = null

		for(let index = 1; index < mergedRanges.length; index += 1){
			let gapStart = mergedRanges[index - 1][1]
			let gapEnd = mergedRanges[index][0]

			if(gapEnd - gapStart < 2 || gapStart >= idealPixels){
				continue
			}

			let candidatePixels = idealPixels < gapEnd ? idealPixels : (gapStart + gapEnd) / 2

			if(candidatePixels > startPixels + sliceWidth * .25 && (bestPixels === null || candidatePixels > bestPixels)){
				bestPixels = candidatePixels
			}
		}

		return bestPixels
	}

	let buildSlices = (scale) => {
		let sliceWidth = pageWidthPixels / scale
		let slices = []
		let startPixels = 0
		let isClean = true

		while(startPixels < treeWidthPixels - 1){
			if(treeWidthPixels - startPixels <= sliceWidth){
				slices.push([startPixels, treeWidthPixels])

				break
			}

			let cutPixels = findCut(startPixels, sliceWidth)

			if(cutPixels === null){
				isClean = false
				cutPixels = startPixels + sliceWidth
			}

			slices.push([startPixels, cutPixels])

			startPixels = cutPixels
		}

		return { isClean : isClean, scale : scale, slices : slices }
	}

	// If a page cannot end between two cards at the size that fits the height, the tree is printed a little smaller until every page can, down to 60 per cent of that size
	let sliceResult = buildSlices(heightScale)

	for(let factor = .95; !sliceResult.isClean && factor >= .6; factor -= .05){
		sliceResult = buildSlices(heightScale * factor)
	}

	let scale = sliceResult.scale
	let slices = sliceResult.slices
	let sliceWidthPixels = pageWidthPixels / scale

	let lifespanText = getTreeLifespanText(focusPerson)
	let generationText = `${describeCount(treeState.ancestorRows, `generation`, `generations`)} of ancestors, ${describeCount(treeState.descendantRows, `generation`, `generations`)} of descendants`
	let metaText = [lifespanText, generationText, treeState.isDirectLineage ? `direct lineage only` : ``].filter((part) => part != ``).join(` \u00b7 `)
	let dateText = new Date().toLocaleDateString(undefined, { day : `numeric`, month : `long`, year : `numeric` })
	let sheetElement = document.createElement(`div`)

	sheetElement.id = `treePrintSheet`

	for(let [sliceIndex, slice] of slices.entries()){
		// On a page of several the window is as wide as the page, so the lines that go on to the next page are drawn to the edge of the paper, and the cards that begin after the cut are hidden, they are on the next page
		let sliceWidth = slices.length == 1 ? slice[1] - slice[0] : sliceWidthPixels
		let canvasCopy = canvasElement.cloneNode(true)

		if(slices.length > 1){
			for(let cardElement of canvasCopy.querySelectorAll(`.treeCard[data-tree-key]`)){
				if(cardBoxes[cardElement.dataset.treeKey].left >= slice[1] - 1){
					cardElement.style.visibility = `hidden`
				}
			}
		}

		for(let copiedElement of [canvasCopy, ...canvasCopy.querySelectorAll(`*`)]){
			for(let attributeName of [`id`, `onclick`, `onkeydown`, `tabindex`]){
				copiedElement.removeAttribute(attributeName)
			}
		}

		canvasCopy.style.fontSize = getComputedStyle(canvasElement).fontSize
		canvasCopy.style.height = `${treeHeightPixels}px`
		canvasCopy.style.left = `${-slice[0]}px`
		canvasCopy.style.width = `${treeWidthPixels}px`

		let pageElement = document.createElement(`div`)

		pageElement.className = `sheetPage`
		pageElement.style.cssText = `height: ${pageHeightPixels}px; width: ${pageWidthPixels}px;`
		pageElement.innerHTML = `<div class="sheetHeader"><div class="sheetTitle">Family Tree \u2014 ${escapeHtml(getNameLabel(focusPerson))}</div><div class="sheetMeta">${escapeHtml(metaText)}${slices.length > 1 ? ` \u00b7 Page ${sliceIndex + 1} of ${slices.length}` : ``}</div></div><div class="treeBody" style="height: ${treeHeightPixels}px; margin-bottom: ${-treeHeightPixels * (1 - scale)}px; margin-left: ${slices.length == 1 ? Math.max((pageWidthPixels - sliceWidth * scale) / 2, 0) : 0}px; transform: scale(${scale}); transform-origin: 0 0; width: ${sliceWidth}px;"><div class="treeViewport" style="height: ${treeHeightPixels}px; width: ${sliceWidth}px;"></div></div><div class="sheetFooter">Printed ${escapeHtml(dateText)}${slices.length > 1 ? ` \u00b7 Page ${sliceIndex + 1} of ${slices.length}` : ``}</div>`

		pageElement.querySelector(`.treeViewport`).append(canvasCopy)
		sheetElement.append(pageElement)
	}

	let pageStyleElement = document.createElement(`style`)

	pageStyleElement.id = `treePrintPageStyle`
	pageStyleElement.textContent = `@page{ size: landscape; margin: 10mm; }`

	document.head.append(pageStyleElement)
	document.body.append(sheetElement)
	document.documentElement.classList.add(`treePrint`)

	treePrintStartedAt = Date.now()

	// The print starts a moment later so the sheets are drawn first, and some browsers say the print is over before it is, so the sheets are taken away a little after the print has ended, or when the page is used again
	setTimeout(() => window.print(), 150)
}

let treePrintStartedAt = 0

// Takes the sheet, the page setup and the class of the root away, it runs after the print and before a new one starts
function clearTreePrint() {
	document.getElementById(`treePrintSheet`)?.remove()
	document.getElementById(`treePrintPageStyle`)?.remove()
	document.documentElement.classList.remove(`treePrint`)
}

// The end of the print is read three ways, afterprint, the print media leaving, and the first use of the page after the print began, each takes the sheet away a little late, so the print itself is never cut short
function clearTreePrintLater() {
	if(!document.documentElement.classList.contains(`treePrint`)){
		return
	}

	setTimeout(clearTreePrint, 500)
}

window.addEventListener(`afterprint`, clearTreePrintLater)

window.matchMedia(`print`).addEventListener(`change`, (event) => {
	if(!event.matches){
		clearTreePrintLater()
	}
})

for(let eventName of [`pointerdown`, `keydown`]){
	document.addEventListener(eventName, () => {
		if(document.documentElement.classList.contains(`treePrint`) && Date.now() - treePrintStartedAt > 1500){
			clearTreePrint()
		}
	}, true)
}

function resetTreeFocus() {
	treeState.focusId = treeState.startId

	renderTree()
}

// The first click on a card centres the tree on that person, a click on the card that is already in the middle closes the tree and opens the profile, which goes into the back history like any other person that is opened
function clickTreeCard(personId) {
	personId = Number(personId)

	if(personId === treeState.focusId){
		closeTreeDialog()
		viewPerson(personId)

		return
	}

	treeState.focusId = personId

	renderTree()
}

function handleTreeCardKey(event, personId) {
	if(event.key == `Enter` || event.key == ` `){
		event.preventDefault()
		clickTreeCard(personId)
	}
}

// The divisions follow the height of the view and the lines are drawn again whenever the view or the canvas changes size, which is when the window is resized or the tiers are rebuilt
let treeResizeObserver = new ResizeObserver(() => {
	if(document.getElementById(`treeDialog`).open){
		updateTreeDivisionHeight()
		drawTreeLines()
		updateTreeScrollHint()
	}
})

treeResizeObserver.observe(document.getElementById(`treeCanvas`))
treeResizeObserver.observe(document.getElementById(`treeViewport`))

// The rail of letters A to Z in the list of the directory, a letter is available when a family name group of the list that is shown starts with it, with the accents taken off, a group with no family name, or one that starts with something that is not a letter, is under #, which is only there when one is shown, the rail is drawn again with the list, so a tree that is chosen decides which letters are there, it sticks to the right edge of the list while the list scrolls, and the rows leave room for it
let alphabetRailSpecialLetters = new Map([
	[`\u00c6`, `A`],
	[`\u00d8`, `O`],
	[`\u0152`, `O`],
	[`\u00d0`, `D`],
	[`\u0110`, `D`],
	[`\u0141`, `L`],
	[`\u00de`, `T`]
])
let alphabetRailObserver = null
let alphabetRailLockedLetter = null
let alphabetRailLockTimer = null

function getAlphabetRailLetter(groupElement) {
	let headingText = groupElement.querySelector(`.heading`)?.textContent.trim() ?? ``
	let firstCharacter = headingText.charAt(0).toUpperCase()
	let letter = (alphabetRailSpecialLetters.get(firstCharacter) ?? firstCharacter).normalize(`NFD`).replace(/[\u0300-\u036f]/g, ``).toUpperCase()

	return groupElement.dataset.groupKey == `` || !/^[A-Z]$/.test(letter) ? `#` : letter
}

// The first group of every letter, in the order of the list
function findAlphabetRailTargets(groupsElement) {
	let targets = new Map()

	for(let groupElement of groupsElement.querySelectorAll(`:scope > .group`)){
		let letter = getAlphabetRailLetter(groupElement)

		if(!targets.has(letter)){
			targets.set(letter, groupElement)
		}
	}

	return targets
}

// The rail is as high as the list, so it fills the edge of it and every letter has the same share
function updateAlphabetRailHeight() {
	let groupsElement = document.querySelector(`#directory > .groups`)
	let railElement = groupsElement?.querySelector(`:scope > .alphabetRail`)

	if(railElement){
		railElement.style.setProperty(`--railHeight`, `${groupsElement.clientHeight}px`)
	}
}

function setAlphabetRailActiveLetter(railElement, letter) {
	for(let letterElement of railElement.querySelectorAll(`.letter`)){
		letterElement.classList.toggle(`active`, letterElement.dataset.letter == letter)
	}
}

// The letter of the group at the top of the list, the first group that still has some of it in view
function syncAlphabetRail(groupsElement, railElement) {
	let topEdge = groupsElement.getBoundingClientRect().top + 2
	let topGroupElement = [...groupsElement.querySelectorAll(`:scope > .group`)].find((groupElement) => groupElement.getBoundingClientRect().bottom > topEdge)

	setAlphabetRailActiveLetter(railElement, topGroupElement ? getAlphabetRailLetter(topGroupElement) : null)
}

function renderAlphabetRail() {
	let groupsElement = document.querySelector(`#directory > .groups`)

	alphabetRailObserver?.disconnect()
	alphabetRailObserver = null
	alphabetRailLockedLetter = null

	clearTimeout(alphabetRailLockTimer)

	if(!groupsElement){
		return
	}

	let targets = findAlphabetRailTargets(groupsElement)

	if(targets.size == 0){
		return
	}

	let letters = [...`ABCDEFGHIJKLMNOPQRSTUVWXYZ`, ...(targets.has(`#`) ? [`#`] : [])]

	groupsElement.classList.add(`hasRail`)
	groupsElement.insertAdjacentHTML(`afterbegin`, `<div class="alphabetRail" role="navigation" aria-label="Jump to a family name">${letters.map((letter) => `<button type="button" class="letter" data-letter="${letter}" tabindex="${targets.has(letter) ? 0 : -1}"${targets.has(letter) ? `` : ` disabled`}>${letter}</button>`).join(``)}</div>`)

	let railElement = groupsElement.querySelector(`:scope > .alphabetRail`)

	// A click scrolls the list itself, nothing else on the page, to the group, a scroll that the click started is not followed by the highlight until it has come to rest, because the highlight would jump through every letter on the way
	railElement.addEventListener(`click`, (event) => {
		let letterElement = event.target.closest?.(`.letter:not(:disabled)`)
		let groupElement = letterElement ? targets.get(letterElement.dataset.letter) : null

		event.preventDefault()
		event.stopPropagation()

		if(!groupElement){
			return
		}

		alphabetRailLockedLetter = letterElement.dataset.letter

		setAlphabetRailActiveLetter(railElement, alphabetRailLockedLetter)
		armAlphabetRailLock(groupsElement, railElement)

		groupsElement.scrollTo({
			behavior : `smooth`,
			top : Math.max(0, groupElement.getBoundingClientRect().top - groupsElement.getBoundingClientRect().top + groupsElement.scrollTop - 8)
		})
	})

	groupsElement.addEventListener(`scroll`, () => {
		if(alphabetRailLockedLetter !== null){
			armAlphabetRailLock(groupsElement, railElement)

			return
		}

		syncAlphabetRail(groupsElement, railElement)
	}, {
		passive : true
	})

	alphabetRailObserver = new ResizeObserver(() => updateAlphabetRailHeight())
	alphabetRailObserver.observe(groupsElement)

	updateAlphabetRailHeight()
	syncAlphabetRail(groupsElement, railElement)
}

// The scroll that a click started is over when the list has not scrolled for a moment, then the highlight follows the list again
function armAlphabetRailLock(groupsElement, railElement) {
	clearTimeout(alphabetRailLockTimer)

	alphabetRailLockTimer = setTimeout(() => {
		alphabetRailLockedLetter = null

		syncAlphabetRail(groupsElement, railElement)
	}, 160)
}

let originalRenderDirectoryForAlphabetRail = renderDirectory

renderDirectory = () => {
	originalRenderDirectoryForAlphabetRail()
	renderAlphabetRail()
}

let originalSetDirectoryVisibleForAlphabetRail = setDirectoryVisible

setDirectoryVisible = (isVisible) => {
	originalSetDirectoryVisibleForAlphabetRail(isVisible)

	if(isVisible){
		updateAlphabetRailHeight()
	}
}

// Every file has been read now, so the extensions that wrap functions of other files are put on, and then the app starts
installNameCueWrappers()
startApp()