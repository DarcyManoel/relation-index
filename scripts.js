let persons = JSON.parse(localStorage.getItem(`persons`)) || {}

// The history is the list of viewed people with the active person last, it is saved as well so a refresh brings back the same person and deleting still falls back to the one viewed before, ids of people that no longer exist are dropped when it is loaded
let activeHistory = (JSON.parse(localStorage.getItem(`activeHistory`)) || []).filter((id) => persons[id])

// What the note under the Export button needs, when the last export was and how many changes were made since, it is kept in the browser so it survives closing the page, savedDataText is the people as they were at the last save, so the next save can tell whether anything changed
let exportState = {
	exportedAt : null,
	changeCount : 0,
	loadedAt : null,
	loadedSource : null,
	lastChangedAt : null,
	...JSON.parse(localStorage.getItem(`exportState`))
}
let savedDataText = null
let exportWarningChangeCount = 20
let exportUrgentChangeCount = 5

// Everything that has to survive a refresh is written here
function saveData() {
	localStorage.setItem(`persons`, JSON.stringify(persons))
	localStorage.setItem(`activeHistory`, JSON.stringify(activeHistory))

	countChangesSinceLastSave()
}

// Names are typed by the user and end up inside innerHTML, so markup characters are escaped first
function escapeHtml(text) {
	return `${text}`
		.replaceAll(`&`, `&amp;`)
		.replaceAll(`<`, `&lt;`)
		.replaceAll(`>`, `&gt;`)
		.replaceAll(`"`, `&quot;`)
}

// What the new person dialog is filled from and read back into, the same shape as a person who is being added from the relations dialog, { firstName, nickname, lastName, birthName, gender, birth, death, isDeceased }, firstName is the given name and lastName is the family name, which are the keys that names have always been saved under, nickname and birthName are only there when they were typed, gender is the value of one of the genderOptions or null, and birth and death are { day, month, year } as typed or null when nothing was typed
let newPersonDraft = {
	firstName : null,
	nickname : null,
	lastName : null,
	birthName : null,
	gender : null,
	birth : null,
	death : null,
	isDeceased : false
}
let personCreateNameIssue = `A person needs a given or family name.`

function getBlankPersonCreateState() {
	return {
		firstName : null,
		nickname : null,
		lastName : null,
		birthName : null,
		gender : null,
		birth : null,
		death : null,
		isDeceased : false
	}
}

// One row of day, month and year boxes, the ids start with the prefix of the form so one page can hold several of these forms at once
function buildPersonCreateDateHtml(prefix, kind, date) {
	return `<div class="dateInputs"><label class="day"><span class="name">Day</span><input id="${prefix}${kind}Day" type="text" inputmode="numeric" maxlength="2" autocomplete="off" value="${escapeHtml(date?.day ?? ``)}"></label><label class="month"><span class="name">Month</span><input id="${prefix}${kind}Month" type="text" inputmode="numeric" maxlength="2" autocomplete="off" value="${escapeHtml(date?.month ?? ``)}"></label><label class="year"><span class="name">Year</span><input id="${prefix}${kind}Year" type="text" inputmode="numeric" maxlength="4" autocomplete="off" value="${escapeHtml(date?.year ?? ``)}"></label></div>`
}

// The gender values are a row of small buttons, the chosen one is kept in a hidden box of the form so it can be read like any other box
function buildPersonCreateGenderHtml(prefix, genderValue) {
	return genderOptions
		.map((option, index) => `<div class="choice${option.value === genderValue ? ` selected` : ``}" onclick="choosePersonCreateGender('${prefix}', ${index})">${option.label}</div>`)
		.join(``)
}

// The one set of boxes for making a person, a given name and a nickname, a family name and a birth name, a gender, a birth date, a death date and the mark that the person is deceased with no date, there is no source, link or note, the new person dialog and both quick-create panels of the relations dialog are built from this, so they look and behave the same, the html is only built when a form opens, because building it again while typing would take the cursor away
function buildPersonCreateHtml(prefix, state) {
	return `<div class="heading">Personal Names</div><div class="nameInputs"><label class="first"><span class="name">Given Name</span><input id="${prefix}First" type="text" autocomplete="off" value="${escapeHtml(state.firstName ?? ``)}"></label><label class="last"><span class="name">Nickname</span><input id="${prefix}Nickname" type="text" autocomplete="off" value="${escapeHtml(state.nickname ?? ``)}"></label></div><div class="heading">Family Names</div><div class="nameInputs"><label class="first"><span class="name">Family Name</span><input id="${prefix}Last" type="text" placeholder=" " autocomplete="off" value="${escapeHtml(state.lastName ?? ``)}"></label><button type="button" class="arrow" title="Move Family Name to Birth Name (or swap)" onclick="moveFamilyNameToBirthName('${prefix}Last', '${prefix}BirthName')">\u2192</button><label class="last"><span class="name">Birth Name</span><input id="${prefix}BirthName" type="text" autocomplete="off" value="${escapeHtml(state.birthName ?? ``)}"></label></div><div class="heading">Gender</div><input id="${prefix}Gender" type="hidden" value="${escapeHtml(state.gender ?? ``)}"><div class="choices" id="${prefix}GenderChoices">${buildPersonCreateGenderHtml(prefix, state.gender)}</div><div class="heading">Birth</div>${buildPersonCreateDateHtml(prefix, `Birth`, state.birth)}<div class="heading">Death</div>${buildPersonCreateDateHtml(prefix, `Death`, state.death)}<label class="checkbox"><input id="${prefix}Deceased" type="checkbox"${state.isDeceased ? ` checked` : ``}>Deceased, date unknown</label>`
}

// Reads the boxes of one form, a date with nothing typed is no date, and a death date makes the deceased box meaningless, so it counts as not checked
function readPersonCreateState(prefix) {
	let readBox = (suffix) => document.getElementById(`${prefix}${suffix}`).value.trim()
	let readDate = (suffix) => {
		let date = {
			day : readBox(`${suffix}Day`),
			month : readBox(`${suffix}Month`),
			year : readBox(`${suffix}Year`)
		}

		return Object.values(date).every((part) => part == ``) ? null : date
	}
	let death = readDate(`Death`)

	return {
		firstName : readBox(`First`) || null,
		nickname : readBox(`Nickname`) || null,
		lastName : readBox(`Last`) || null,
		birthName : readBox(`BirthName`) || null,
		gender : readBox(`Gender`) || null,
		birth : readDate(`Birth`),
		death : death,
		isDeceased : !death && document.getElementById(`${prefix}Deceased`).checked
	}
}

// A person needs a first or a last name, and a date that is typed has to be a real one, the same as in the date dialog, the answer is what is wrong, or an empty text
function getPersonCreateIssue(state) {
	if(!state.firstName && !state.lastName){
		return personCreateNameIssue
	}

	for(let [label, date] of [[`Birth`, state.birth], [`Death`, state.death]]){
		let issue = date ? getDateIssue(date.day, date.month, date.year) : ``

		if(issue != ``){
			return `${label}: ${issue}`
		}
	}

	return ``
}

// The new person dialog writes what is wrong below its buttons, and every form of the add dialog writes it below the buttons of that dialog
function getPersonCreateIssueId(prefix) {
	return prefix == `newPerson` ? `newPersonIssue` : `addRelationIssue`
}

// Writes what is wrong under the buttons, and when it is the missing name both name boxes get the red border that pulses once, taking the class off and putting it back after a redraw is what starts the pulse again when the boxes were already red, an empty text clears everything, label is put in front of the text for a form that is not the main one, the text shown is remembered so typing a name can take away that text and no other
function showPersonCreateIssue(prefix, issue, label = ``) {
	let issueElement = document.getElementById(getPersonCreateIssueId(prefix))
	let nameInputs = [`First`, `Last`].map((suffix) => document.getElementById(`${prefix}${suffix}`))

	for(let nameInput of nameInputs){
		nameInput.classList.remove(`invalid`)
	}

	if(issue == personCreateNameIssue){
		void nameInputs[0].offsetWidth

		for(let nameInput of nameInputs){
			nameInput.classList.add(`invalid`)
		}
	}

	issueElement.textContent = issue == `` ? `` : `\u26a0 ${label}${issue}`

	if(issue == personCreateNameIssue){
		issueElement.dataset.nameIssuePrefix = prefix
		issueElement.dataset.nameIssueText = issueElement.textContent
	} else {
		delete issueElement.dataset.nameIssuePrefix
		delete issueElement.dataset.nameIssueText
	}
}

// Keeps a form up to date while it is typed in, the deceased box is disabled and cleared while any part of a death date is typed, the same as in the date dialog, and typing a first or a last name takes the red border off both name boxes and the missing name text away, a form whose boxes are not built yet is left alone
function updatePersonCreateForm(prefix) {
	let deceasedElement = document.getElementById(`${prefix}Deceased`)

	if(!deceasedElement){
		return
	}

	let hasDeathPart = [`Day`, `Month`, `Year`].some((suffix) => document.getElementById(`${prefix}Death${suffix}`).value.trim() != ``)

	deceasedElement.disabled = hasDeathPart

	if(hasDeathPart){
		deceasedElement.checked = false
	}

	let nameInputs = [`First`, `Last`].map((suffix) => document.getElementById(`${prefix}${suffix}`))

	if(nameInputs.some((nameInput) => nameInput.value.trim() != ``)){
		for(let nameInput of nameInputs){
			nameInput.classList.remove(`invalid`)
		}

		let issueElement = document.getElementById(getPersonCreateIssueId(prefix))

		if(issueElement.dataset.nameIssuePrefix == prefix && issueElement.textContent == issueElement.dataset.nameIssueText){
			issueElement.textContent = ``
		}
	}
}

// Choosing the gender that is already chosen clears it again
function choosePersonCreateGender(prefix, index) {
	let genderInput = document.getElementById(`${prefix}Gender`)

	genderInput.value = genderInput.value == genderOptions[index].value ? `` : genderOptions[index].value

	document.getElementById(`${prefix}GenderChoices`).innerHTML = buildPersonCreateGenderHtml(prefix, genderInput.value)
}

// Makes the page for a person from the state of a form and answers the id of the new person, the new person has the next free id, a gender, a date, or the mark that they are deceased is only there when it was given, and none of it has a link or a note
function createPersonRecord(state) {
	let ids = Object.keys(persons).map(Number)
	let newId = ids.length > 0 ? Math.max(...ids) + 1 : 1
	let newPerson = {
		names : {
			preferredVariantIndex : 0,
			variants : [
				{
					firstName : state.firstName || null,
					lastName : state.lastName || null,
					...(state.nickname ? { nickname : state.nickname } : {}),
					...(state.birthName ? { birthName : state.birthName } : {}),
					links : [],
					note : null
				}
			]
		}
	}

	if(genderOptions.some((option) => option.value === state.gender)){
		newPerson.gender = {
			preferredVariantIndex : 0,
			variants : [
				{
					value : state.gender,
					links : [],
					note : null
				}
			]
		}
	}

	for(let kind of [`birth`, `death`]){
		let date = state[kind]

		if(date){
			newPerson[kind] = {
				preferredVariantIndex : 0,
				variants : [
					{
						year : date.year == `` ? null : Number(date.year),
						month : date.month == `` ? null : Number(date.month),
						day : date.day == `` ? null : Number(date.day),
						links : [],
						note : null
					}
				]
			}
		}
	}

	if(state.isDeceased && !newPerson.death){
		newPerson.isDeceased = true
	}

	persons[newId] = newPerson

	return newId
}

// Adding a person opens a dialog with the same boxes as the quick-create panels of the relations dialog, the person only exists once Create is pressed with a valid form, so cancelling and closing the dialog leave nothing behind
function addPerson() {
	newPersonDraft = getBlankPersonCreateState()

	document.getElementById(`newPersonFields`).innerHTML = buildPersonCreateHtml(`newPerson`, newPersonDraft)
	document.getElementById(`newPersonIssue`).textContent = ``

	updatePersonCreateForm(`newPerson`)

	document.getElementById(`newPersonDialog`).showModal()
}

function closeNewPerson() {
	document.getElementById(`newPersonDialog`).close()
}

// Every keystroke keeps the deceased box and the red name boxes up to date
function updateNewPersonDialog() {
	updatePersonCreateForm(`newPerson`)
}

// A form that is not valid stays open and says why under the buttons, otherwise the person is made, the dialog closes and the new person is shown, which also saves
function saveNewPerson(event) {
	event.preventDefault()

	newPersonDraft = readPersonCreateState(`newPerson`)

	let issue = getPersonCreateIssue(newPersonDraft)

	if(issue != ``){
		showPersonCreateIssue(`newPerson`, issue)

		return
	}

	let newId = createPersonRecord(newPersonDraft)

	closeNewPerson()
	viewPerson(newId)
}

// The window prompt is a confirm so nothing is removed unless OK is pressed, then every visit to that person is taken out of the history, and the directory of all people is opened, the history still holds the person viewed before, so back from the directory returns to them
function deletePerson() {
	let id = activeHistory.at(-1)

	if(!persons[id] || !window.confirm(`Delete ${getNameLabel(persons[id])}?`)){
		return
	}

	unlinkPersonFromRelations(id)

	delete persons[id]
	activeHistory = activeHistory.filter((historyId) => historyId != id)

	openDirectory()
}

// Ids come back from localStorage as text so they are turned into numbers first, a person is only added to the history when they are not already the one on screen, and an id with no person clears the profile and shows the directory of all people instead
function viewPerson(id = activeHistory.at(-1)) {
	id = Number(id)

	clearProfileFocus()

	let shouldFocusRelation = focusFirstRelationOnLoad

	focusFirstRelationOnLoad = false

	let person = persons[id]

	if(!person){
		document.getElementById(`header`).hidden = true

		document.getElementById(`name`).innerHTML = ``
		document.getElementById(`gender`).innerHTML = ``
		document.querySelector(`#header > .silhouette`).className = `silhouette unknown`
		document.getElementById(`lifespan`).innerHTML = ``

		clearRelations()
		clearTimeline()
		clearLifeEvents()
		clearPlaces()
		openDirectory()

		return
	}

	if(activeHistory.at(-1) !== id){
		activeHistory.push(id)
	}

	setDirectoryVisible(false)
	saveData()
	updateRecentMenu()

	document.getElementById(`name`).innerHTML = `<span class="rename" onclick="editName()">${buildNameHtml(getPreferredName(person))}</span> <sup class="delete" onclick="deletePerson()">delete</sup>`

	document.querySelector(`#header > .silhouette`).className = `silhouette ${getPreferredGender(person)?.value ?? `unknown`}`
	document.getElementById(`gender`).innerHTML = buildGenderHtml(person)
	document.getElementById(`lifespan`).innerHTML = buildLifespanHtml(person)
	document.getElementById(`header`).hidden = false

	// What can be worked out from the parents is worked out each time a person is shown, and saved when it changed something
	if(runRelationInference(id)){
		saveData()
	}

	renderRelations(id)
	renderTimeline(id)
	renderLifeEvents(id)
	renderPlaces(id)

	if(shouldFocusRelation){
		focusFirstProfileRelation()
	}
}

// The menu lists the 10 most recent people other than the one on screen, newest first, each person only once
function updateRecentMenu() {
	let currentId = activeHistory.at(-1)
	let recentIds = [...new Set([...activeHistory].reverse())]
		.filter((id) => id !== currentId && persons[id])
		.slice(0, 10)

	document.getElementById(`recent`).innerHTML = recentIds
		.map((id) => `<div class="person" onclick="viewPerson(${id})">${escapeHtml(getNameLabel(persons[id]))}</div>`)
		.join(``)
}

// Going back drops the person on screen, and any repeats of them at the end of the history, so the person viewed before is shown, and nothing happens when there is nobody earlier, while the directory is open nobody is dropped, back simply shows the person that was on screen before the directory was opened
function goBack() {
	if(isDirectoryOpen() && persons[activeHistory.at(-1)]){
		viewPerson()

		return
	}

	let currentId = activeHistory.at(-1)
	let previousIndex = activeHistory.findLastIndex((historyId) => historyId !== currentId)

	if(previousIndex == -1){
		return
	}

	activeHistory = activeHistory.slice(0, previousIndex + 1)

	viewPerson()
}

// The search box is split into words and a person matches when every word is found in one of their entered names, which are searched by the given name, the nickname, the family name and the birth name, upper and lower case do not matter, so "smi jo" finds "John Smith" as well as "Smith Jonas", and a nickname or a birth name finds the person, the result shows it, with the birth name behind the name in brackets
function splitSearchTerms(text) {
	return text.toLowerCase().split(/\s+/).filter((term) => term != ``)
}

function getSearchTerms() {
	return splitSearchTerms(document.getElementById(`search`).value)
}

function isNameMatching(name, terms) {
	let nameText = formatNameSearchText(name).toLowerCase()

	return terms.every((term) => nameText.includes(term))
}

// Every entered name is searched, not just the starred one, because a person may be remembered by a name that is not the one shown on their page, the starred name is the one listed when it matches, otherwise the first entry that does, and the list is sorted by that name
function findPersonMatches(terms) {
	let matches = []

	for(let [id, person] of Object.entries(persons)){
		let preferredName = getPreferredName(person)
		let matchedName = [preferredName, ...(person.names?.variants ?? [])].find((name) => isNameMatching(name, terms))

		if(!matchedName){
			continue
		}

		matches.push({
			id : id,
			text : formatNameTextWithBirth(matchedName),
			isPreferred : matchedName === preferredName,
			label : getNameLabel(person)
		})
	}

	return matches.sort((firstMatch, secondMatch) => firstMatch.text.localeCompare(secondMatch.text))
}

// Wraps every part of the text that matches a word in a mark, the places where the words are found are collected first and overlapping or touching ones are joined so the marks never nest, and every piece of text is escaped on its own
function buildHighlightHtml(text, terms) {
	let lowerText = text.toLowerCase()
	let foundRanges = []

	for(let term of terms){
		let startIndex = lowerText.indexOf(term)

		while(startIndex != -1){
			foundRanges.push({
				startIndex : startIndex,
				endIndex : startIndex + term.length
			})

			startIndex = lowerText.indexOf(term, startIndex + term.length)
		}
	}

	foundRanges.sort((firstRange, secondRange) => firstRange.startIndex - secondRange.startIndex)

	let joinedRanges = []

	for(let range of foundRanges){
		let lastRange = joinedRanges.at(-1)

		if(lastRange && range.startIndex <= lastRange.endIndex){
			lastRange.endIndex = Math.max(lastRange.endIndex, range.endIndex)
		} else {
			joinedRanges.push({ ...range })
		}
	}

	let html = ``
	let position = 0

	for(let range of joinedRanges){
		html += `${escapeHtml(text.slice(position, range.startIndex))}<mark>${escapeHtml(text.slice(range.startIndex, range.endIndex))}</mark>`
		position = range.endIndex
	}

	return `${html}${escapeHtml(text.slice(position))}`
}

// The fine text says how the person is related to the person on screen, or Person when they are not, and when the name that matched is not the starred one the name the page shows is added so the result is not a surprise, when there is a path to the person the fine text can be held under the mouse, the stylesheet fills it from left to right while it is held and the path dialog opens when the fill is complete, moving the mouse away stops the fill so nothing opens, clicking still opens the person like everywhere else on the result
function buildSearchResultHtml(match, terms) {
	let pathAttributes = hasKinshipPath(match.id) ? ` class="kind hasPath" onanimationend="openKinshipDialog(${match.id})"` : ` class="kind"`

	return `<div class="result" onclick="openSearchResult(${match.id})"><div class="text">${buildHighlightHtml(match.text, terms)}</div><div${pathAttributes}>${escapeHtml(getKinshipLabel(match.id))}${match.isPreferred ? `` : ` \u00b7 shown as ${escapeHtml(match.label)}`}</div></div>`
}

// Runs on every keystroke and when the box is focused again, an empty box lists nothing, only people can be found
function updateSearch() {
	searchSelectedIndex = -1

	document.getElementById(`results`).classList.remove(`keyboardNav`)

	let terms = getSearchTerms()
	let resultsElement = document.getElementById(`results`)

	if(terms.length == 0){
		resultsElement.innerHTML = ``

		updateSearchScrollCue()

		return
	}

	let personMatches = findPersonMatches(terms)

	placeSearchMatches = findPlaceMatches(terms)

	if(personMatches.length == 0 && placeSearchMatches.length == 0){
		resultsElement.innerHTML = `<div class="none">No results found</div>`

		updateSearchScrollCue()

		return
	}

	resultsElement.innerHTML = `<div class="moreCue top">\u2191 more</div>${personMatches.length > 0 ? `<div class="heading">People</div>${personMatches.map((match) => buildSearchResultHtml(match, terms)).join(``)}` : ``}${placeSearchMatches.length > 0 ? `<div class="heading">Places</div>${placeSearchMatches.map((match, index) => buildPlaceSearchResultHtml(match, index, terms)).join(``)}` : ``}<div class="moreCue bottom">\u2193 more</div>`

	updateSearchScrollCue()
}

// The results have a cue stuck to the top and one stuck to the bottom, both are always in the results and only shown or hidden, so the height of what is scrolled never changes and a scroll that is going on is never interrupted, the top one is shown while the results are scrolled down, the bottom one while there are more results below, and the margins of a few pixels are for the rounding of the scroll position
function updateSearchScrollCue() {
	let resultsElement = document.getElementById(`results`)
	let isOverflowing = resultsElement.scrollHeight > resultsElement.clientHeight + 2

	resultsElement.querySelector(`.moreCue.top`)?.classList.toggle(`visible`, resultsElement.scrollTop > 4)
	resultsElement.querySelector(`.moreCue.bottom`)?.classList.toggle(`visible`, isOverflowing && resultsElement.scrollTop + resultsElement.clientHeight < resultsElement.scrollHeight - 4)
}

function closeSearch() {
	document.getElementById(`search`).value = ``

	searchSelectedIndex = -1

	document.getElementById(`results`).classList.remove(`keyboardNav`)

	updateSearch()

	document.getElementById(`search`).blur()
}

function openSearchResult(id) {
	viewPerson(id)
	closeSearch()
}

// The result that the arrow keys are on, counted from the top, and minus one while none is selected, it is reset whenever the results are drawn again
let searchSelectedIndex = -1

// Moves the selected mark one result up or down and stays on the first or the last result at the ends, the selected result is scrolled into view, and nothing happens when there are no results
function moveSearchSelection(step) {
	let resultElements = [...document.querySelectorAll(`#results > .result`)]

	if(resultElements.length == 0){
		return
	}

	searchSelectedIndex = Math.min(Math.max(searchSelectedIndex + step, 0), resultElements.length - 1)

	document.getElementById(`results`).classList.add(`keyboardNav`)

	for(let [index, resultElement] of resultElements.entries()){
		resultElement.classList.toggle(`selected`, index == searchSelectedIndex)
	}

	resultElements[searchSelectedIndex].scrollIntoView({
		block : `nearest`
	})
}

// The arrow keys move through the results, Enter opens the selected result, or the first one when none is selected, and Escape gives up the search
function handleSearchKey(event) {
	if(event.key == `Escape`){
		closeSearch()
	} else if(event.key == `ArrowDown` || event.key == `ArrowUp`){
		event.preventDefault()

		moveSearchSelection(event.key == `ArrowDown` ? 1 : -1)
	} else if(event.key == `Enter`){
		(document.querySelector(`#results > .result.selected`) ?? document.querySelector(`#results > .result`))?.click()
	}
}

// Scrolling the results shows or hides the cues at the top and the bottom, and they are worked out again when the search box is focused, because the results are shown again then, pressing the mouse inside the results must not take the focus from the search box, which keeps the results shown and keeps the wheel scrolling for as long as the pointer is there
document.getElementById(`results`).addEventListener(`scroll`, updateSearchScrollCue)
document.getElementById(`search`).addEventListener(`focus`, updateSearchScrollCue)
document.getElementById(`results`).onmousedown = (event) => event.preventDefault()

// Where the pointer was at the last mouse move over the results, scrolling a result into view makes the page send a mouse move with the same coordinates, so only a move to other coordinates counts, the first move only remembers where the pointer is, and a real move takes the keyboard mode off and clears the selected result, which gives the highlight back to the result under the pointer
let lastSearchMouseX = null
let lastSearchMouseY = null

document.getElementById(`results`).addEventListener(`mousemove`, (event) => {
	let hasMoved = lastSearchMouseX !== null && (event.clientX !== lastSearchMouseX || event.clientY !== lastSearchMouseY)

	lastSearchMouseX = event.clientX
	lastSearchMouseY = event.clientY

	if(!hasMoved){
		return
	}

	searchSelectedIndex = -1

	document.getElementById(`results`).classList.remove(`keyboardNav`)

	for(let resultElement of document.querySelectorAll(`#results > .result.selected`)){
		resultElement.classList.remove(`selected`)
	}
})

// The place on the active profile that the keyboard is on, counted over getProfileFocusTargets, and minus one while there is none, the place itself carries the kbdFocus class
let profileFocusIndex = -1

// Everything on the profile that the keyboard can go to, in the order it is on the page, the name, the gender, the birth and death lines, and then for each list of relations only its entries when it has any, because the entries are what is gone through, and only its heading when it has none, the dash of an empty list is never a place of its own, what is not on screen is left out, such as the gender line of a person with none
function getProfileNavTargets() {
	let targets = [...document.querySelectorAll(`#name, #gender, #lifespan > .date`)]

	for(let roleElement of document.querySelectorAll(`#relations > .role`)){
		let populatedEntries = roleElement.querySelectorAll(`.entries > .entry:not(.empty)`)

		if(populatedEntries.length > 0){
			targets.push(...populatedEntries)
		} else {
			targets.push(roleElement.querySelector(`.heading`))
		}
	}

	let placeEntries = document.querySelectorAll(`#places > .entries > .entry:not(.empty)`)

	if(placeEntries.length > 0){
		targets.push(...placeEntries)
	} else {
		let placesHeading = document.querySelector(`#places > .heading`)

		if(placesHeading){
			targets.push(placesHeading)
		}
	}

	// The life events come after the places, so Down from the end of the left column goes into the right column, first the Add Event heading and then every event that is shown, which depends on the filter, and Up from the heading goes back to the end of the left column
	let lifeEventsHeading = document.querySelector(`#lifeEvents > .header > .heading`)

	if(lifeEventsHeading){
		targets.push(lifeEventsHeading, ...document.querySelectorAll(`#lifeEvents .events > .event`))
	}

	return targets.filter((element) => element.getClientRects().length > 0)
}

function clearProfileFocus() {
	for(let element of document.querySelectorAll(`.kbdFocus`)){
		element.classList.remove(`kbdFocus`)
	}

	profileFocusIndex = -1
}

// Puts the focus on one place of the list, the place that had it before loses it, and the new place is scrolled into view, nothing happens when there is no such place
function setProfileFocus(index) {
	let target = getProfileNavTargets()[index]

	if(!target){
		return
	}

	for(let element of document.querySelectorAll(`.kbdFocus`)){
		element.classList.remove(`kbdFocus`)
	}

	target.classList.add(`kbdFocus`)

	// The keyboard and the mouse never highlight an event at the same time, so what the mouse had lit in the life events goes out, and the dot of the event on the line of time lights up with its row
	for(let element of document.querySelectorAll(`#lifeEvents .hovered`)){
		element.classList.remove(`hovered`)
	}

	if(target.matches(`#lifeEvents .event`)){
		document.querySelector(`#lifeEvents .track > .dot[data-index="${target.dataset.index}"]`)?.classList.add(`kbdFocus`)
	}

	profileFocusIndex = index

	target.scrollIntoView({
		block : `nearest`,
		behavior : `smooth`
	})
}

// Moves the focus one place down or up and stays on the first or the last place at the ends, the first arrow press goes to the first place when going down and to the last when going up
function moveProfileFocus(step) {
	let targetCount = getProfileNavTargets().length

	if(targetCount == 0){
		return
	}

	setProfileFocus(profileFocusIndex == -1 ? (step > 0 ? 0 : targetCount - 1) : Math.min(Math.max(profileFocusIndex + step, 0), targetCount - 1))
}

// Set when Enter opens a relation, so the page of that person puts the focus on their first relation straight away and the keyboard can carry on from there
let focusFirstRelationOnLoad = false

// The first place inside the relations, or the very first place when the relations have none
function focusFirstProfileRelation() {
	let firstRelationIndex = getProfileNavTargets().findIndex((element) => element.closest(`#relations`))

	setProfileFocus(firstRelationIndex == -1 ? 0 : firstRelationIndex)
}

// What E does on the place that has the focus, the name, the gender and the dates open their dialogs, and a relations heading or an entry of a list opens the relations dialog on that list
function editProfileFocus(element) {
	if(element.id == `name`){
		editName()
	} else if(element.id == `gender`){
		editGender()
	} else if(element.matches(`#lifespan > .date`)){
		if(element.querySelector(`.label`).textContent.startsWith(`birth`)){
			editBirth()
		} else {
			editDeath()
		}
	} else {
		if(element.closest(`#lifeEvents`)){
			editLifeEventFocus(element)
		} else if(element.closest(`#places`)){
			openPlacesDialog(Number(element.dataset.placeIndex ?? 0))
		} else {
			openRelationsDialog(element.closest(`.role`).dataset.role)
		}
	}
}

// What Enter does on the place that has the focus, an entry with a page opens that page, an entry with no page, which is plain text or the dash of an empty list, opens the relations dialog on its list, and everywhere else it is the same as E
function openProfileFocus(element) {
	if(element.closest(`#lifeEvents`)){
		openLifeEventFocus(element)
	} else if(element.closest(`#places`) && element.matches(`.entry:not(.empty)`)){
		element.click()
	} else if(element.matches(`.entry`)){
		let linkedName = element.querySelector(`.name.linked`)

		if(linkedName){
			focusFirstRelationOnLoad = true

			linkedName.click()
		} else {
			editProfileFocus(element)
		}
	} else {
		editProfileFocus(element)
	}
}

// The directory of all people is shown instead of the profile, never together with it, it is on screen when the toolbar button was pressed, when there is no person to show, and after the person on screen was deleted, hiding either one clears the keyboard focus of the directory, because the rows it pointed at are about to be drawn again or are gone
function isDirectoryOpen() {
	return !document.getElementById(`directory`).hidden
}

function setDirectoryVisible(isVisible) {
	clearDirectoryFocus()

	document.getElementById(`directory`).hidden = !isVisible
	document.getElementById(`profile`).hidden = isVisible
}

// Draws the directory and shows it, the history is left alone so the person who was on screen before can still be reached with back, and the history is saved because a deleted person has just been taken out of it
function openDirectory() {
	clearProfileFocus()
	clearTimeline()
	clearLifeEvents()
	clearPlaces()
	renderDirectory()
	setDirectoryVisible(true)
	updateRecentMenu()
	saveData()
}

// The people of the directory are grouped by the last name of their starred name, names are compared without case, accents and extra spaces, so Smith and SMITH are one group, the groups are in alphabetical order and the people with no last name are the final group, the people of a group go from the earliest birth to the latest, and the people with no birth year are at the bottom of their group, a birth with no month or day counts as the first of the year, so a less exact date comes before a more exact one of the same year, people with the same birth are put in the order of their names, and then of their ids, so the order never changes between two drawings
function getDirectoryBirthParts(person) {
	let birth = getPreferredDate(person, `birth`)

	if(birth?.year == null){
		return null
	}

	return [birth.year, birth.month ?? 0, birth.day ?? 0]
}

function compareDirectoryEntries(firstEntry, secondEntry) {
	let birthDifference = 0

	if(firstEntry.birthParts && secondEntry.birthParts){
		birthDifference = firstEntry.birthParts
			.map((part, partIndex) => part - secondEntry.birthParts[partIndex])
			.find((difference) => difference != 0) ?? 0
	} else if(firstEntry.birthParts){
		birthDifference = -1
	} else if(secondEntry.birthParts){
		birthDifference = 1
	}

	return birthDifference || getNameLabel(firstEntry.person).localeCompare(getNameLabel(secondEntry.person)) || firstEntry.personId - secondEntry.personId
}

// The people are grouped by their family name, and a person whose birth name is different from their family name is also listed under their birth name as a cross-reference, which only points to the page, so every person is still only one person, the number of people in the header counts the people and not the rows
function getDirectoryGroups() {
	let groups = new Map()
	let addEntry = (groupName, entry) => {
		let groupKey = normalizeNameText(groupName)

		if(!groups.has(groupKey)){
			groups.set(groupKey, {
				groupKey : groupKey,
				title : `No family name`,
				entries : []
			})
		}

		groups.get(groupKey).entries.push({
			...entry,
			groupName : groupName
		})
	}

	for(let [personId, person] of Object.entries(persons)){
		let preferredName = getPreferredName(person)
		let entry = {
			person : person,
			personId : Number(personId),
			birthParts : getDirectoryBirthParts(person)
		}

		addEntry(preferredName.lastName ?? ``, entry)

		if(hasDistinctBirthName(preferredName)){
			addEntry(preferredName.birthName, {
				...entry,
				isReference : true
			})
		}
	}

	for(let group of groups.values()){
		group.entries.sort(compareDirectoryEntries)

		if(group.groupKey != ``){
			group.title = group.entries[0].groupName
		}
	}

	return [...groups.values()].sort((firstGroup, secondGroup) => firstGroup.groupKey == `` ? 1 : secondGroup.groupKey == `` ? -1 : firstGroup.groupKey.localeCompare(secondGroup.groupKey))
}

// The years of a person as they are shown in the directory, a living person runs up to present, a person who is dead with no death year has a question mark for the end, and a person with no known year at all has unknown dates
function getDirectoryLifespanText(person) {
	let birth = getPreferredDate(person, `birth`)
	let death = getPreferredDate(person, `death`)

	if(birth?.year == null){
		return death?.year == null ? `Dates unknown` : `? \u2013 ${death.year}`
	}

	if(death?.year != null){
		return `${birth.year} \u2013 ${death.year}`
	}

	return `${birth.year} \u2013 ${death != null || person.isDeceased === true ? `?` : `present`}`
}

function hasDirectoryRelations(person) {
	return [`parents`, `siblings`, `partners`, `children`].some((role) => (person.relations?.[role] ?? []).length > 0)
}

// What is still missing on a person, a gender, a birth or any relation, the tags are grey and sit at the right of the row
function getDirectoryMissingTags(person) {
	let missingTags = []

	if(!getPreferredGender(person)){
		missingTags.push(`No gender`)
	}

	if(!getPreferredDate(person, `birth`)){
		missingTags.push(`No birth`)
	}

	if(!hasDirectoryRelations(person)){
		missingTags.push(`No relations`)
	}

	return missingTags
}

// One row, the badge is tinted by the starred gender like on the profile, and clicking the row opens the person
function buildDirectoryPersonHtml(entry) {
	let genderValue = getPreferredGender(entry.person)?.value ?? `unknown`
	let tagsHtml = getDirectoryMissingTags(entry.person)
		.map((tagText) => `<span class="tag">${tagText}</span>`)
		.join(``)

	if(entry.isReference){
		return buildDirectoryReferenceHtml(entry)
	}

	return `<div class="person" data-person-id="${entry.personId}" onclick="viewPerson(${entry.personId})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="name">${buildNameHtml(getPreferredName(entry.person), true)}</span><span class="lifespan">${escapeHtml(getDirectoryLifespanText(entry.person))}</span></span><span class="missing">${tagsHtml}</span></div>`
}

// A cross-reference under the birth name of a person, the given name, the nickname, the birth name and where the person is listed, such as Jane (née Brown) → see Smith, it is muted, it has no badge or tags, and clicking it opens the same page
function buildDirectoryReferenceHtml(entry) {
	let name = getPreferredName(entry.person)
	let givenText = [name.firstName, name.nickname ? `'${name.nickname}'` : null].filter((part) => part).join(` `)

	return `<div class="person reference" data-person-id="${entry.personId}" onclick="viewPerson(${entry.personId})"><span class="info"><span class="name">${escapeHtml(`${givenText ? `${givenText} ` : ``}(n\u00e9e ${name.birthName}) \u2192 see ${name.lastName || `No family name`}`)}</span></span></div>`
}

function buildDirectoryGroupHtml(group) {
	return `<div class="group"><div class="heading">${escapeHtml(group.title)}</div><div class="people">${group.entries.map(buildDirectoryPersonHtml).join(``)}</div></div>`
}

// The header with the number of people is always there, an empty database gets a message that says how to add the first person
function renderDirectory() {
	let personCount = Object.keys(persons).length
	let headerHtml = `<div class="header"><span class="summary"><span class="title">People</span><span class="count">${personCount}</span></span><span class="audit" onclick="openAudit()">Audit (${scanDatabaseAudit().length})</span></div>`

	if(personCount == 0){
		document.getElementById(`directory`).innerHTML = `${headerHtml}<div class="empty">Nobody is here yet, press add to create the first person.</div>`

		return
	}

	document.getElementById(`directory`).innerHTML = `${headerHtml}<div class="groups">${getDirectoryGroups().map(buildDirectoryGroupHtml).join(``)}</div>`
}

// The database audit looks at every person each time it is asked, so the count in the header of the directory and the list in the dialog are always live and nothing about it is saved, an item is { personId, categoryKey, description, role, placeIndex }, role is only set for an unverified item and is the list of relations that the item is about, so opening the item can go straight to that list in the relations dialog, and placeIndex is only set for a place item and is the position of the place in the person, so opening the item can go straight to that place in the places dialog, the categories are in the order of the filter row
let auditCategories = [
	{
		key : `missingBirth`,
		label : `Missing birth`
	},
	{
		key : `missingDeath`,
		label : `Missing death`
	},
	{
		key : `unverified`,
		label : `Unverified`
	},
	{
		key : `dateAnomalies`,
		label : `Date anomalies`
	},
	{
		key : `duplicates`,
		label : `Duplicates`
	},
	{
		key : `places`,
		label : `Places`
	}
]
let auditMaximumAgeYears = 120
let auditMinimumParentGapYears = 12

// The filter that is chosen in the dialog, all or the key of one category, and the items that the list shows right now, so a click on a row knows which item it is, both are set whenever the dialog is drawn
let auditCategoryKey = `all`
let auditShownItems = []

function buildAuditItem(personId, categoryKey, description, role = null, placeIndex = null) {
	return {
		personId : Number(personId),
		categoryKey : categoryKey,
		description : description,
		role : role,
		placeIndex : placeIndex
	}
}

function getAuditYearsText(yearCount) {
	return `${yearCount} ${yearCount == 1 ? `year` : `years`}`
}

// A source of a relation counts as unverified when the page worked it out, on its own or carried by a typed source
function isAuditInferredVariant(variant) {
	return variant.isAutoInferred === true || variant.hasInference === true
}

// Two dates are compared part by part, the year first, and as soon as a part is not known on either side nothing more can be said, so the answer is 0, otherwise it is negative when the first date is earlier
function compareAuditDates(firstDate, secondDate) {
	for(let part of [`year`, `month`, `day`]){
		if(firstDate[part] == null || secondDate[part] == null){
			return 0
		}

		if(firstDate[part] != secondDate[part]){
			return firstDate[part] - secondDate[part]
		}
	}

	return 0
}

function getAuditMissingBirthItems() {
	return Object.entries(persons)
		.filter(([personId, person]) => getPreferredDate(person, `birth`)?.year == null)
		.map(([personId]) => buildAuditItem(personId, `missingBirth`, `No birth year is known.`))
}

function getAuditMissingDeathItems() {
	return Object.entries(persons)
		.filter(([personId, person]) => person.isDeceased === true && getPreferredDate(person, `death`)?.year == null)
		.map(([personId]) => buildAuditItem(personId, `missingDeath`, `Marked as deceased, but no death year is known.`))
}

// One item for each list of relations that holds a source the page worked out, it names the people on that list, so the item says what is waiting to be confirmed
function getAuditUnverifiedItems() {
	let items = []

	for(let [personId, person] of Object.entries(persons)){
		for(let role of relationRoles){
			let inferredLabels = (person.relations?.[role] ?? [])
				.filter((entry) => isRenderableRelationEntry(entry) && entry.variants.some(isAuditInferredVariant))
				.map((entry) => getRelationEntryLabel(entry))

			if(inferredLabels.length == 0){
				continue
			}

			items.push(buildAuditItem(personId, `unverified`, `Inferred ${relationRoleLabels[role].toLowerCase()} to confirm: ${inferredLabels.join(`, `)}`, role))
		}
	}

	return items
}

// Every pair of a parent and a child that has a biological link in the starred source, from either side, each pair once, the answer is a list of { parentId, childId }
function getAuditBiologicalPairs() {
	let pairs = new Map()

	for(let [personId, person] of Object.entries(persons)){
		for(let role of [`children`, `parents`]){
			for(let entry of person.relations?.[role] ?? []){
				let variant = entry.personId == null ? null : getPreferredRelationVariant(entry)

				if(!variant || variant.subtype != `biological` || !persons[entry.personId]){
					continue
				}

				let parentId = role == `children` ? Number(personId) : entry.personId
				let childId = role == `children` ? entry.personId : Number(personId)

				pairs.set(`${parentId}:${childId}`, {
					parentId : parentId,
					childId : childId
				})
			}
		}
	}

	return [...pairs.values()]
}

// A death before the birth, an age over auditMaximumAgeYears, which for a person with no death that is not marked as deceased is the age today, and a parent who was born after their biological child or less than auditMinimumParentGapYears years before, the parent is the person the last kind is listed on
function getAuditDateAnomalyItems() {
	let items = []
	let currentYear = new Date().getFullYear()

	for(let [personId, person] of Object.entries(persons)){
		let birth = getPreferredDate(person, `birth`)
		let death = getPreferredDate(person, `death`)

		if(birth?.year == null){
			continue
		}

		if(death?.year != null){
			if(compareAuditDates(death, birth) < 0){
				items.push(buildAuditItem(personId, `dateAnomalies`, `Death (${death.year}) is before birth (${birth.year}).`))
			} else if(death.year - birth.year > auditMaximumAgeYears){
				items.push(buildAuditItem(personId, `dateAnomalies`, `Age at death would be ${death.year - birth.year}, born ${birth.year} and died ${death.year}.`))
			}
		} else if(person.isDeceased !== true && currentYear - birth.year > auditMaximumAgeYears){
			items.push(buildAuditItem(personId, `dateAnomalies`, `Born ${birth.year} with no death recorded, which makes them ${currentYear - birth.year}.`))
		}
	}

	for(let pair of getAuditBiologicalPairs()){
		let parentBirth = getPreferredDate(persons[pair.parentId], `birth`)
		let childBirth = getPreferredDate(persons[pair.childId], `birth`)

		if(parentBirth?.year == null || childBirth?.year == null){
			continue
		}

		let gapYears = childBirth.year - parentBirth.year
		let childName = getNameLabel(persons[pair.childId])

		if(gapYears >= auditMinimumParentGapYears){
			continue
		}

		if(gapYears < 0){
			items.push(buildAuditItem(pair.parentId, `dateAnomalies`, `Born ${parentBirth.year}, ${getAuditYearsText(-gapYears)} after their biological child ${childName} (${childBirth.year}).`))
		} else if(gapYears == 0){
			items.push(buildAuditItem(pair.parentId, `dateAnomalies`, `Born in ${parentBirth.year}, the same year as their biological child ${childName}.`))
		} else {
			items.push(buildAuditItem(pair.parentId, `dateAnomalies`, `Born ${parentBirth.year}, only ${getAuditYearsText(gapYears)} before their biological child ${childName} (${childBirth.year}).`))
		}
	}

	// The custom events of every person, the start and the end of an event that has both, a year before the birth or after the death of the person is flagged, and so is an end that is before the start
	for(let [personId, person] of Object.entries(persons)){
		let customBirthYear = getPreferredDate(person, `birth`)?.year
		let customDeathYear = getPreferredDate(person, `death`)?.year

		for(let customEvent of person.customEvents ?? []){
			let datedParts = [[customEvent.title, customEvent.date]]

			if(customEvent.endDate){
				datedParts.push([customEvent.endTitle, customEvent.endDate])
			}

			for(let [partTitle, partDate] of datedParts){
				if(customBirthYear != null && partDate.year < customBirthYear){
					items.push(buildAuditItem(personId, `dateAnomalies`, `Event \u201c${partTitle}\u201d (${partDate.year}) is before birth (${customBirthYear}).`))
				}

				if(customDeathYear != null && partDate.year > customDeathYear){
					items.push(buildAuditItem(personId, `dateAnomalies`, `Event \u201c${partTitle}\u201d (${partDate.year}) is after death (${customDeathYear}).`))
				}
			}

			if(customEvent.endDate && compareAuditDates(customEvent.endDate, customEvent.date) < 0){
				items.push(buildAuditItem(personId, `dateAnomalies`, `The end of \u201c${customEvent.title}\u201d (${customEvent.endDate.year}) is before its start (${customEvent.date.year}).`))
			}
		}
	}

	// The marriage or union date and the separation date of a partner link, each pair once, on the first of the two people, a date before the birth or after the death of either partner is flagged, and so is a separation that is before the marriage or union, a partner written as plain text has no birth or death to check
	let seenPartnerKeys = new Set()

	for(let [personId, person] of Object.entries(persons)){
		for(let entry of person.relations?.partners ?? []){
			if(!isRenderableRelationEntry(entry)){
				continue
			}

			let pairKey = entry.personId == null ? `${personId}:${entry.text}` : [Number(personId), Number(entry.personId)].sort((firstId, secondId) => firstId - secondId).join(`:`)

			if(seenPartnerKeys.has(pairKey)){
				continue
			}

			seenPartnerKeys.add(pairKey)

			let partnerName = getRelationEntryLabel(entry)
			let subjects = entry.personId == null ? [person] : [person, persons[entry.personId]]

			for(let variant of entry.variants){
				let startLabel = variant.subtype == `married` ? `Marriage to` : `Union with`
				let datedEvents = [
					{
						label : startLabel,
						date : variant.date
					},
					{
						label : `Separation from`,
						date : variant.subtype == `separated` ? variant.endDate : null
					}
				].filter((datedEvent) => datedEvent.date?.year != null)

				for(let datedEvent of datedEvents){
					for(let subject of subjects){
						let subjectBirthYear = getPreferredDate(subject, `birth`)?.year
						let subjectDeathYear = getPreferredDate(subject, `death`)?.year

						if(subjectBirthYear != null && datedEvent.date.year < subjectBirthYear){
							items.push(buildAuditItem(personId, `dateAnomalies`, `${datedEvent.label} ${partnerName} (${datedEvent.date.year}) is before ${getNameLabel(subject)}\u2019s birth (${subjectBirthYear}).`))
						}

						if(subjectDeathYear != null && datedEvent.date.year > subjectDeathYear){
							items.push(buildAuditItem(personId, `dateAnomalies`, `${datedEvent.label} ${partnerName} (${datedEvent.date.year}) is after ${getNameLabel(subject)}\u2019s death (${subjectDeathYear}).`))
						}
					}
				}

				if(variant.subtype == `separated` && variant.date && variant.endDate && compareAuditDates(variant.endDate, variant.date) < 0){
					items.push(buildAuditItem(personId, `dateAnomalies`, `Separation from ${partnerName} (${formatDateText(variant.endDate)}) is before the marriage or union (${formatDateText(variant.date)}).`))
				}
			}
		}
	}

	return items
}

// People are the same when their given and family names are the same without case, accents and extra spaces, a nickname or a birth name is not looked at, a person with no name at all is never a duplicate
function getAuditDuplicateItems() {
	let groups = new Map()
	let items = []

	for(let [personId, person] of Object.entries(persons)){
		let preferredName = getPreferredName(person)

		if(!preferredName.firstName && !preferredName.lastName){
			continue
		}

		let groupKey = normalizeNameText(formatNameKeyText(preferredName))

		if(!groups.has(groupKey)){
			groups.set(groupKey, [])
		}

		groups.get(groupKey).push(Number(personId))
	}

	for(let groupIds of groups.values()){
		if(groupIds.length < 2){
			continue
		}

		for(let personId of groupIds){
			let otherIds = groupIds.filter((groupId) => groupId != personId)
			let otherLifespans = otherIds.map((otherId) => getDirectoryLifespanText(persons[otherId])).join(`, `)

			items.push(buildAuditItem(personId, `duplicates`, `Same name as ${otherIds.length == 1 ? `another profile` : `${otherIds.length} other profiles`} (${otherLifespans}).`))
		}
	}

	return items
}

// A place name that is close to another one in the database, such as one that only differs by punctuation or spaces, one that is the start of the other, or one with an abbreviation, one item for each person and each of those place names, it names the places it is close to and how many people use them, and it carries the position of the place in the person, so opening the item goes straight to that place in the places dialog to be standardised
function getAuditPlaceItems() {
	let similarPlaces = getSimilarPlaces()
	let items = []

	for(let [personId, person] of Object.entries(persons)){
		let seenKeys = new Set()

		for(let [placeIndex, place] of (person.places ?? []).entries()){
			let placeKey = normalizeNameText(place.name)
			let closePlaces = similarPlaces.get(placeKey)

			if(!closePlaces || seenKeys.has(placeKey)){
				continue
			}

			seenKeys.add(placeKey)

			let closePlaceTexts = closePlaces.slice(0, 3).map((closePlace) => `\u201c${closePlace.name}\u201d (${describeCount(closePlace.personCount, `person`, `people`)})`)
			let moreText = closePlaces.length > 3 ? ` and ${closePlaces.length - 3} more` : ``

			items.push(buildAuditItem(personId, `places`, `\u201c${place.name}\u201d is close to ${closePlaceTexts.join(`, `)}${moreText}.`, null, placeIndex))
		}
	}

	return items
}

function getAuditCategoryIndex(item) {
	return auditCategories.findIndex((category) => category.key == item.categoryKey)
}

// Everything that is flagged, in the order of the categories and then of the names, so the list never jumps around between two drawings
function scanDatabaseAudit() {
	return [
		...getAuditMissingBirthItems(),
		...getAuditMissingDeathItems(),
		...getAuditUnverifiedItems(),
		...getAuditDateAnomalyItems(),
		...getAuditDuplicateItems(),
		...getAuditPlaceItems()
	].sort((firstItem, secondItem) => getAuditCategoryIndex(firstItem) - getAuditCategoryIndex(secondItem) || getNameLabel(persons[firstItem.personId]).localeCompare(getNameLabel(persons[secondItem.personId])) || firstItem.personId - secondItem.personId)
}

// One row, the badge is tinted by the starred gender like in the directory, the tag is the category, and clicking the row opens the person
function buildAuditRowHtml(item, index) {
	let person = persons[item.personId]
	let genderValue = getPreferredGender(person)?.value ?? `unknown`
	let categoryLabel = auditCategories[getAuditCategoryIndex(item)].label

	return `<div class="row" onclick="openAuditItem(${index})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="top"><span class="name">${escapeHtml(getNameLabel(person))}</span><span class="tag">${escapeHtml(categoryLabel)}</span></span><span class="issue">${escapeHtml(item.description)}</span></span></div>`
}

// The filter pills show how many items each category has, the list shows the items of the chosen one
function renderAudit() {
	let items = scanDatabaseAudit()
	let filters = [{ key : `all`, label : `All` }, ...auditCategories]

	document.getElementById(`auditFilters`).innerHTML = filters
		.map((filter) => `<div class="choice${filter.key == auditCategoryKey ? ` selected` : ``}" onclick="setAuditCategory('${filter.key}')">${filter.label} ${filter.key == `all` ? items.length : items.filter((item) => item.categoryKey == filter.key).length}</div>`)
		.join(``)

	auditShownItems = items.filter((item) => auditCategoryKey == `all` || item.categoryKey == auditCategoryKey)

	document.getElementById(`auditList`).innerHTML = auditShownItems.length == 0 ? `<div class="none">Nothing is flagged here.</div>` : auditShownItems.map(buildAuditRowHtml).join(``)
}

function openAudit() {
	auditCategoryKey = `all`

	renderAudit()

	document.getElementById(`auditDialog`).showModal()
}

function closeAudit() {
	document.getElementById(`auditDialog`).close()
}

function setAuditCategory(categoryKey) {
	auditCategoryKey = categoryKey

	renderAudit()
}

// The dialog closes and the person is opened, an unverified item also opens the relations dialog on its list, so the inferred source can be reviewed and confirmed there
function openAuditItem(index) {
	let item = auditShownItems[index]

	if(!item || !persons[item.personId]){
		return
	}

	closeAudit()
	viewPerson(item.personId)

	if(item.role){
		openRelationsDialog(item.role)
	}

	if(item.placeIndex != null){
		openPlacesDialog(item.placeIndex)
	}
}

// The row of the directory that the keyboard is on, counted from the top, and minus one while there is none, the row carries the kbdFocus class, and while the keyboard is on a row the directory has the keyboardNav class, which switches the highlight of the mouse off so only one row is ever highlighted
let directoryFocusIndex = -1

function getDirectoryRows() {
	return [...document.querySelectorAll(`#directory .person`)]
}

function clearDirectoryFocus() {
	for(let element of document.querySelectorAll(`#directory .kbdFocus`)){
		element.classList.remove(`kbdFocus`)
	}

	document.getElementById(`directory`).classList.remove(`keyboardNav`)

	directoryFocusIndex = -1
}

// Puts the focus on one row, the row that had it before loses it, and the new row is scrolled into view, nothing happens when there is no such row
function setDirectoryFocus(index) {
	let target = getDirectoryRows()[index]

	if(!target){
		return
	}

	for(let element of document.querySelectorAll(`#directory .kbdFocus`)){
		element.classList.remove(`kbdFocus`)
	}

	target.classList.add(`kbdFocus`)

	document.getElementById(`directory`).classList.add(`keyboardNav`)

	directoryFocusIndex = index

	target.scrollIntoView({
		block : `nearest`,
		behavior : `smooth`
	})
}

// Moves the focus one row down or up and stays on the first or the last row at the ends, the first arrow press goes to the first row when going down and to the last when going up
function moveDirectoryFocus(step) {
	let rowCount = getDirectoryRows().length

	if(rowCount == 0){
		return
	}

	setDirectoryFocus(directoryFocusIndex == -1 ? (step > 0 ? 0 : rowCount - 1) : Math.min(Math.max(directoryFocusIndex + step, 0), rowCount - 1))
}

// Enter opens the person of the row that has the focus, and nothing happens while no row has it
function openDirectoryFocus() {
	let target = getDirectoryRows()[directoryFocusIndex]

	if(target){
		viewPerson(target.dataset.personId)
	}
}

// The keys of the directory, the arrows move through the rows, Enter opens the row, and Escape gives the focus up
function handleDirectoryKey(event) {
	if(event.key == `ArrowDown` || event.key == `ArrowUp`){
		event.preventDefault()

		moveDirectoryFocus(event.key == `ArrowDown` ? 1 : -1)
	} else if(event.key == `Enter` && directoryFocusIndex !== -1){
		event.preventDefault()

		openDirectoryFocus()
	} else if(event.key == `Escape`){
		clearDirectoryFocus()
	}
}

// Where the pointer was at the last mouse move, the focus of the keyboard is only given up when the pointer really moved, because the page also gets mouse moves when it scrolls or changes under a pointer that is standing still, and those come with the same coordinates
let lastMouseX = null
let lastMouseY = null

document.addEventListener(`mousemove`, (event) => {
	let hasMoved = event.clientX !== lastMouseX || event.clientY !== lastMouseY

	lastMouseX = event.clientX
	lastMouseY = event.clientY

	if(profileFocusIndex !== -1 && hasMoved){
		clearProfileFocus()
	}

	if(directoryFocusIndex !== -1 && hasMoved){
		clearDirectoryFocus()
	}
})

function openShortcuts() {
	document.getElementById(`shortcutsDialog`).showModal()
}

function closeShortcuts() {
	document.getElementById(`shortcutsDialog`).close()
}

// Ctrl or Cmd and S always exports, the browser would otherwise offer to save the page, every other shortcut is a single key and is left alone while typing in a box, while a modifier is held, and while any dialog is open, apart from the keys that close the shortcuts dialog, which is open on its own with nothing typed in it, the single keys are / for the shortcuts, S for the search box, the arrows and E and Enter and Escape for the profile, and Space or * for the significance of a life event that has the focus, because S is already the search, and while the directory is open the arrows and Enter and Escape are for its rows instead
document.addEventListener(`keydown`, (event) => {
	if((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === `s`){
		event.preventDefault()

		if(!event.repeat){
			exportData()
		}

		return
	}

	let target = event.target

	if(event.ctrlKey || event.metaKey || event.altKey || [`INPUT`, `TEXTAREA`, `SELECT`].includes(target.tagName) || target.isContentEditable){
		return
	}

	if(document.getElementById(`shortcutsDialog`).open){
		if(event.key == `/` || event.key == `Escape`){
			event.preventDefault()

			closeShortcuts()
		}

		return
	}

	if(document.querySelector(`dialog[open]`)){
		return
	}

	let focusedElement = document.querySelector(`.kbdFocus`)

	if(event.key == `/`){
		event.preventDefault()

		openShortcuts()
	} else if(event.key.toLowerCase() == `s`){
		event.preventDefault()

		document.getElementById(`search`).focus()
		document.getElementById(`search`).select()
	} else if(isDirectoryOpen()){
		handleDirectoryKey(event)
	} else if(event.key == `ArrowDown` || event.key == `ArrowUp`){
		event.preventDefault()

		moveProfileFocus(event.key == `ArrowDown` ? 1 : -1)
	} else if((event.key == ` ` || event.key == `*`) && focusedElement?.matches(`#lifeEvents .event`)){
		event.preventDefault()

		if(!event.repeat){
			toggleLifeEventFocusSignificance(focusedElement)
		}
	} else if(event.key.toLowerCase() == `e` && focusedElement){
		event.preventDefault()

		editProfileFocus(focusedElement)
	} else if(event.key == `Enter` && focusedElement){
		event.preventDefault()

		openProfileFocus(focusedElement)
	} else if(event.key == `Escape`){
		clearProfileFocus()
	}
})

// A birth or a death is a list of entered dates because sources disagree, each entry is { year, month, day, links, note } with null for every part that is not known, links being a list of web addresses and note being optional, preferredVariantIndex is the starred entry that the person's page shows, and a person with no entered dates has no such property at all
let monthNames = [`Jan`, `Feb`, `Mar`, `Apr`, `May`, `Jun`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec`]
let monthFullNames = [`January`, `February`, `March`, `April`, `May`, `June`, `July`, `August`, `September`, `October`, `November`, `December`]
let editedDateKind = `birth`

// Both lists are edited together in one dialog, so each has its own copy in dateDrafts, and dateDraft is the copy of the side on show, the death copy also keeps whether the person is declared dead with no date
let dateDrafts = {}
let dateDraft = {
	variants : [],
	preferredVariantIndex : 0,
	selectedIndex : 0
}

// A person who is not marked as deceased and who must be at least this old is flagged as improbably old
let improbableAge = 110

// Only web addresses become clickable links so a pasted javascript: address can never run when it is clicked
function isWebAddress(url) {
	return /^https?:\/\//i.test(url)
}

// A link is shown as its host name so long addresses do not fill the dialog, and anything that does not parse as an address is shown as typed
function getLinkLabel(url) {
	try {
		return new URL(url).hostname.replace(`www.`, ``)
	} catch {
		return url
	}
}

// The optional note and links go on a second line of an entry, the note first and then every link, a link is only clickable when it is a web address, and clicking it must not also select the entry, every kind of entry draws its second line here
function buildVariantExtraHtml(variant) {
	let extraParts = []

	if(variant.note){
		extraParts.push(escapeHtml(variant.note))
	}

	for(let link of variant.links ?? []){
		extraParts.push(isWebAddress(link)
			? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${escapeHtml(getLinkLabel(link))}</a>`
			: escapeHtml(link))
	}

	return extraParts.length > 0 ? `<span class="extra">${extraParts.join(` \u00b7 `)}</span>` : ``
}

// The links of a source are a list of texts that are not empty, a source saved by an older version has a single link, which becomes a list of one, and anything else is dropped
function sanitizeLinks(variant) {
	let links = Array.isArray(variant.links) ? variant.links : typeof variant.link == `string` ? [variant.link] : []

	return links
		.filter((link) => typeof link == `string` && link.trim() != ``)
		.map((link) => link.trim())
}

// A source saved with a single link gets a list of links with that link in it, and the source order that is not used any more is dropped, this is done on the source itself so a person who is loaded is fixed in place
function migrateVariantLinks(variant) {
	variant.links = sanitizeLinks(variant)

	delete variant.link
	delete variant.order
}

// A source can have any number of links, each one has its own box, the boxes are built here and read back by readDynamicLinks whenever the dialog needs them, there is always one empty box at the bottom so the next link can be typed straight away
function createLinkInput(link) {
	let input = document.createElement(`input`)

	input.type = `url`
	input.placeholder = `Link (optional)`
	input.value = link
	input.autocomplete = `off`
	input.autocapitalize = `off`
	input.spellcheck = false

	return input
}

// The links typed in the boxes of one container, every link is trimmed and the empty boxes are left out
function readDynamicLinks(containerId) {
	return [...document.getElementById(containerId).children]
		.map((input) => input.value.trim())
		.filter((link) => link != ``)
}

// Shows one box for every link and one empty box after them, typing in the empty box at the bottom adds another empty box below it, and leaving an earlier empty box removes the extra empty boxes so there is never more than one at the bottom, onChange gets the list of links after every keystroke, the typing is not passed on to the form because onChange is what the dialog updates itself with, when the boxes already hold these links they are left alone so a drawing during typing never takes the cursor away, and the handlers are taken off while the boxes are replaced because taking a box out of the page counts as leaving it
function renderDynamicLinks(containerId, links, onChange) {
	let container = document.getElementById(containerId)

	container.oninput = null
	container.onfocusout = null

	let isUpToDate = container.children.length > 0 && container.lastElementChild.value.trim() == `` && JSON.stringify(readDynamicLinks(containerId)) == JSON.stringify(links)

	if(!isUpToDate){
		container.replaceChildren(...[...links, ``].map(createLinkInput))
	}

	container.oninput = (event) => {
		event.stopPropagation()

		if(container.lastElementChild.value.trim() != ``){
			container.append(createLinkInput(``))
		}

		onChange(readDynamicLinks(containerId))
	}

	container.onfocusout = () => {
		for(let input of [...container.children].slice(0, -1)){
			if(input.value.trim() == ``){
				input.remove()
			}
		}

		if(container.lastElementChild && container.lastElementChild.value.trim() != ``){
			container.append(createLinkInput(``))
		}
	}
}

function getBlankDate() {
	return {
		year : null,
		month : null,
		day : null,
		links : [],
		note : null
	}
}

function isDateEmpty(date) {
	return date.year == null && date.month == null && date.day == null
}

// Dates saved before there were lists were a single { year, month, day }, they become a list of one entry, and every entry that is saved with a single link gets a list of links instead
function migrateDates(person) {
	for(let kind of [`birth`, `death`]){
		if(person[kind] && !Array.isArray(person[kind].variants)){
			person[kind] = {
				preferredVariantIndex : 0,
				variants : [
					{
						year : person[kind].year ?? null,
						month : person[kind].month ?? null,
						day : person[kind].day ?? null,
						links : [],
						note : null
					}
				]
			}
		}

		for(let variant of person[kind]?.variants ?? []){
			if(isPlainObject(variant)){
				migrateVariantLinks(variant)
			}
		}
	}
}

// The entry that the person's page shows, which is the starred one, or null when nothing was entered
function getPreferredDate(person, kind) {
	let field = person[kind]

	if(!field || field.variants.length == 0){
		return null
	}

	return field.variants[field.preferredVariantIndex] ?? field.variants[0]
}

function getDaysInMonth(year, month) {
	let isLeapYear = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0

	return [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

// Any part may be left empty, the parts that are given just have to be real, and a day only makes sense with a month, when the year is unknown a leap year is assumed so the 29th of February is allowed
function getDateIssue(day, month, year) {
	if(year != `` && !/^\d{4}$/.test(year)){
		return `Year needs 4 digits`
	}

	if(month != `` && !(/^\d{1,2}$/.test(month) && Number(month) >= 1 && Number(month) <= 12)){
		return `Month must be 1\u201312`
	}

	if(day != ``){
		if(month == ``){
			return `A day needs a month`
		}

		let mostDays = getDaysInMonth(year == `` ? 2000 : Number(year), Number(month))

		if(!/^\d{1,2}$/.test(day) || Number(day) < 1 || Number(day) > mostDays){
			return `Day must be 1\u2013${mostDays}`
		}
	}

	return ``
}

// 1st, 2nd, 3rd and 4th, with the teens as 11th, 12th and 13th, and 21st, 22nd, 23rd and so on
function getOrdinal(number) {
	let lastTwoDigits = number % 100
	let suffixes = {
		1 : `st`,
		2 : `nd`,
		3 : `rd`
	}

	return `${number}${lastTwoDigits >= 11 && lastTwoDigits <= 13 ? `th` : suffixes[number % 10] ?? `th`}`
}

// A date written out in full with whatever is known, such as 14th Mar 1950, Mar 1950, 1950 or Mar ? when only the month is known
function formatDateText(date) {
	return [
		date.day == null ? `` : getOrdinal(date.day),
		date.month == null ? `` : monthNames[date.month - 1],
		date.year ?? (isDateEmpty(date) ? `` : `?`)
	].filter((part) => part !== ``).join(` `)
}

// A person declared dead with no date gets a death date with nothing known in it, which is shown as a question mark, and a person with no death at all gets nothing
function getDeathDate(person) {
	let death = getPreferredDate(person, `death`)

	if(death){
		return death
	}

	return person.isDeceased ? getBlankDate() : null
}

function getToday() {
	let now = new Date()

	return {
		year : now.getFullYear(),
		month : now.getMonth() + 1,
		day : now.getDate()
	}
}

// The label is always written out in full and the day and month are always shown before the year, a date that was never entered shows a dash
function buildDateHtml(labelText, date, clickText) {
	let valueHtml = `<span class="empty">\u2013</span>`

	if(date){
		let detailText = date.month == null ? `` : `${date.day == null ? `` : `${getOrdinal(date.day)} `}${monthNames[date.month - 1]}`

		valueHtml = `${detailText == `` ? `` : `<span class="detail">${detailText}</span>`}<span class="year">${date.year ?? `?`}</span>`
	}

	return `<span class="date" onclick="${clickText}"><span class="label">${labelText}.</span>${valueHtml}</span>`
}

// The earliest and latest dates a partly known date could really be, an unknown month means January to December and an unknown day means the whole month
function getDateBounds(date) {
	let hasMonth = date.month != null

	return {
		earliest : {
			year : date.year,
			month : hasMonth ? date.month : 1,
			day : hasMonth && date.day != null ? date.day : 1
		},
		latest : {
			year : date.year,
			month : hasMonth ? date.month : 12,
			day : hasMonth ? date.day ?? getDaysInMonth(date.year, date.month) : 31
		}
	}
}

// Whole years lived, one less than the difference in years when the birthday has not come round yet on the later date
function getAgeBetween(birth, death) {
	let isBeforeBirthday = death.month < birth.month || (death.month == birth.month && death.day < birth.day)

	return death.year - birth.year - (isBeforeBirthday ? 1 : 0)
}

// The youngest they can have been is the latest birth against the earliest later date and the oldest is the earliest birth against the latest later date, the later date is the death or today, and null means there are not enough years to say
function getAgeRange(birth, laterDate) {
	if(birth?.year == null || laterDate?.year == null){
		return null
	}

	let birthBounds = getDateBounds(birth)
	let laterBounds = getDateBounds(laterDate)

	return {
		youngest : getAgeBetween(birthBounds.latest, laterBounds.earliest),
		oldest : getAgeBetween(birthBounds.earliest, laterBounds.latest)
	}
}

// Years alone give a range such as 70-71 and enough month and day narrow it to one age, and a warning sign means the later date comes before the birth
function getAgeText(birth, laterDate) {
	let range = getAgeRange(birth, laterDate)

	if(!range){
		return ``
	}

	if(range.oldest < 0){
		return `\u26a0`
	}

	let youngest = Math.max(range.youngest, 0)

	return youngest == range.oldest ? `${range.oldest}` : `${youngest}-${range.oldest}`
}

// The age is written out as years old and a single year is singular, an impossible order of dates says so in words because there is no tooltip to explain a warning sign, and extra html such as the improbably old notice can follow the age
function buildAgeSpan(ageText, className, warningText, extraHtml = ``) {
	if(ageText == ``){
		return ``
	}

	if(ageText == `\u26a0`){
		return `<span class="age ${className}">\u26a0 ${warningText}</span>`
	}

	return `<span class="age ${className}">${ageText} ${ageText == `1` ? `year` : `years`} old${extraHtml == `` ? `` : ` ${extraHtml}`}</span>`
}

// Years since the birth year, written as years ago, for a person who is no longer alive, it is only the difference of two years so it does not depend on the month or the day
function buildYearsAgoSpan(birth) {
	if(birth?.year == null){
		return ``
	}

	let yearCount = getToday().year - birth.year

	if(yearCount < 0){
		return ``
	}

	return `<span class="age yearsAgo">${yearCount} ${yearCount == 1 ? `year` : `years`} ago</span>`
}

// A living person gets their age today beside the birth line, with a coloured notice when they must be at least the improbable age, and clicking the notice opens the death dialog so they can be marked as deceased, a person who is not alive gets the years ago beside the birth line instead, except when an age at death can be shown beside the death line because that age already says it, a death before the birth only has a warning to show so it does not count as an age
function buildAgeHtml(person) {
	let birth = getPreferredDate(person, `birth`)
	let death = getPreferredDate(person, `death`)

	if(death){
		let ageAtDeathText = getAgeText(birth, death)
		let isAgeShown = ageAtDeathText != `` && ageAtDeathText != `\u26a0`

		return `${isAgeShown ? `` : buildYearsAgoSpan(birth)}${buildAgeSpan(ageAtDeathText, `atDeath`, `death is before birth`)}`
	}

	if(person.isDeceased){
		return buildYearsAgoSpan(birth)
	}

	let range = getAgeRange(birth, getToday())
	let alertHtml = range && range.youngest >= improbableAge ? `<span class="alert" onclick="editDeath()">! improbably old, is this person deceased?</span>` : ``

	return buildAgeSpan(getAgeText(birth, getToday()), `current`, `birth is in the future`, alertHtml)
}

// The birth line is always there because it is where a date is first entered, the death line only when there is a death date or the person is declared dead, a person it does not apply to has no death line and gets to the death side from the date dialog, then the ages beside them, the grid in the stylesheet places them in columns
function buildLifespanHtml(person) {
	let birth = getPreferredDate(person, `birth`)
	let hasDeath = getPreferredDate(person, `death`) != null || person.isDeceased == true

	return `${buildDateHtml(`birth`, birth, `editBirth()`)}${hasDeath ? buildDateHtml(`death`, getDeathDate(person), `editDeath()`) : ``}${buildAgeHtml(person)}`
}

function editBirth() {
	editDate(`birth`)
}

function editDeath() {
	editDate(`death`)
}

function readDateForm() {
	return {
		day : document.getElementById(`dateDay`).value.trim(),
		month : document.getElementById(`dateMonth`).value.trim(),
		year : document.getElementById(`dateYear`).value.trim(),
		note : document.getElementById(`dateNote`).value.trim(),
		links : readDynamicLinks(`dateLinks`)
	}
}

function clearDateIssue() {
	document.getElementById(`dateIssue`).textContent = ``
}

function showDateIssue(issue) {
	document.getElementById(`dateIssue`).textContent = `\u26a0 ${issue}`
}

// The boxes always show the selected entry, an empty entry is allowed while editing and is dropped when the dialog is saved
function fillDateForm(date) {
	document.getElementById(`dateDay`).value = date?.day ?? ``
	document.getElementById(`dateMonth`).value = date?.month ?? ``
	document.getElementById(`dateYear`).value = date?.year ?? ``
	document.getElementById(`dateNote`).value = date?.note ?? ``

	renderDynamicLinks(`dateLinks`, date?.links ?? [], () => updateDateDialog())
	clearDateIssue()
}

// Writes the boxes into the selected entry and returns what is wrong with the date, or an empty text when it was written, so an impossible date never reaches the list
function syncDraftFromForm() {
	let form = readDateForm()
	let issue = getDateIssue(form.day, form.month, form.year)

	if(issue != ``){
		return issue
	}

	dateDraft.variants[dateDraft.selectedIndex] = {
		year : form.year == `` ? null : Number(form.year),
		month : form.month == `` ? null : Number(form.month),
		day : form.day == `` ? null : Number(form.day),
		links : form.links,
		note : form.note == `` ? null : form.note
	}

	return ``
}

// The optional note and links go on a second line of the entry, the note first
function buildDateEntryHtml(date, index) {
	let isEmpty = isDateEmpty(date)

	return `<div class="entry${index == dateDraft.selectedIndex ? ` selected` : ``}${isEmpty ? ` blank` : ``}" onclick="selectDateEntry(${index})"><span class="star" onclick="starDateEntry(event, ${index})">${index == dateDraft.preferredVariantIndex ? `\u2605` : `\u2606`}</span><span class="text">${isEmpty ? `New date` : formatDateText(date)}</span><span class="meta"></span><span class="remove" onclick="removeDateEntry(event, ${index})">remove</span>${buildVariantExtraHtml(date)}</div>`
}

// The list of entered dates is only shown once there is something to list, the star marks the entry the page will show
function renderDateList() {
	let isOnlyBlank = dateDraft.variants.length == 1 && isDateEmpty(dateDraft.variants[0])

	document.getElementById(`dateList`).innerHTML = isOnlyBlank ? `` : `<div class="heading"><span>Entered dates</span><span class="action" onclick="addAnotherDate()">+ add another</span></div>${dateDraft.variants.map(buildDateEntryHtml).join(``)}`
}

// The checkbox only means something while there are no dates at all, so any date in the list or in the boxes switches it off and disables it
function syncDeceasedCheckbox() {
	if(editedDateKind != `death`){
		return
	}

	let form = readDateForm()
	let hasAnyDate = dateDraft.variants.some((date) => !isDateEmpty(date)) || form.day != `` || form.month != `` || form.year != ``

	document.getElementById(`dateDeceased`).disabled = hasAnyDate

	if(hasAnyDate){
		document.getElementById(`dateDeceased`).checked = false
	}
}

// A copy of one list for the dialog to work on, with one blank entry when nothing was entered yet, and the selection on the starred entry
function getDateDraft(field) {
	let variants = (field?.variants ?? []).map((date) => ({ ...date, links : [...(date.links ?? [])] }))
	let preferredVariantIndex = field?.preferredVariantIndex ?? 0

	if(variants.length == 0){
		variants.push(getBlankDate())
	}

	return {
		variants : variants,
		preferredVariantIndex : preferredVariantIndex,
		selectedIndex : Math.min(preferredVariantIndex, variants.length - 1)
	}
}

// The tab of the side on show is marked
function renderDateTabs() {
	document.getElementById(`birthTab`).className = editedDateKind == `birth` ? `selected` : ``
	document.getElementById(`deathTab`).className = editedDateKind == `death` ? `selected` : ``
}

// Shows one of the two lists with the boxes filled from its selected entry, the checkbox for a death with no known date only exists on the death side and is filled from what the death copy remembers
function showDateKind(kind) {
	editedDateKind = kind
	dateDraft = dateDrafts[kind]

	document.getElementById(`deceasedLabel`).hidden = kind == `birth`
	document.getElementById(`dateDeceased`).checked = kind == `death` && dateDraft.isDeceased

	fillDateForm(dateDraft.variants[dateDraft.selectedIndex])
	renderDateTabs()
	renderDateList()
	syncDeceasedCheckbox()
}

// The checkbox is one box shared by both sides, so what it says is kept with the death copy before the box is used for anything else
function keepDeceasedFlag() {
	if(editedDateKind == `death`){
		dateDrafts.death.isDeceased = document.getElementById(`dateDeceased`).checked
	}
}

// Changing side keeps what was typed on the side being left, and an impossible date stays put and says why, the same as moving between entries does
function switchDateKind(kind) {
	if(kind == editedDateKind){
		return
	}

	let issue = syncDraftFromForm()

	if(issue != ``){
		showDateIssue(issue)

		return
	}

	keepDeceasedFlag()
	showDateKind(kind)
}

// The dialog works on copies of both lists, so Cancel throws every change away, it opens on the side that was asked for, on the starred entry with the boxes filled in
function editDate(kind) {
	let person = persons[activeHistory.at(-1)]

	if(!person){
		return
	}

	dateDrafts = {
		birth : getDateDraft(person.birth),
		death : getDateDraft(person.death)
	}

	dateDrafts.death.isDeceased = !getPreferredDate(person, `death`) && person.isDeceased == true

	showDateKind(kind)

	document.getElementById(`dateDialog`).showModal()
}

function closeDate() {
	document.getElementById(`dateDialog`).close()
}

// Every keystroke keeps the selected entry, the list and the checkbox up to date, an impossible date simply is not written until it is fixed
function updateDateDialog() {
	clearDateIssue()
	syncDraftFromForm()
	renderDateList()
	syncDeceasedCheckbox()
}

function selectDateEntry(index) {
	let issue = syncDraftFromForm()

	if(issue != ``){
		showDateIssue(issue)

		return
	}

	dateDraft.selectedIndex = index

	fillDateForm(dateDraft.variants[index])
	renderDateList()
	syncDeceasedCheckbox()
}

// A new blank entry is added and selected, unless the selected entry is already blank
function addAnotherDate() {
	let issue = syncDraftFromForm()

	if(issue != ``){
		showDateIssue(issue)

		return
	}

	if(!isDateEmpty(dateDraft.variants[dateDraft.selectedIndex])){
		dateDraft.variants.push(getBlankDate())
		dateDraft.selectedIndex = dateDraft.variants.length - 1
	}

	fillDateForm(dateDraft.variants[dateDraft.selectedIndex])
	renderDateList()
	syncDeceasedCheckbox()
}

// The star is inside a row that selects itself when clicked, so the click is stopped from reaching the row
function starDateEntry(event, index) {
	event.stopPropagation()

	dateDraft.preferredVariantIndex = index

	renderDateList()
}

// Takes one entry out of the copy being edited, nothing is lost for good because Cancel throws the copy away, the click is stopped from reaching the row, the star and the selection follow their entries when the ones before them move up, the star falls back to the first entry when its own entry is removed, and removing the last entry leaves one blank entry so the dialog looks as it does for a person with no date, a date that is typed wrongly in the boxes only blocks removing another entry because removing the selected entry throws those boxes away anyway
function removeDateEntry(event, index) {
	event.stopPropagation()

	if(index != dateDraft.selectedIndex){
		let issue = syncDraftFromForm()

		if(issue != ``){
			showDateIssue(issue)

			return
		}
	}

	dateDraft.variants.splice(index, 1)

	if(dateDraft.variants.length == 0){
		dateDraft.variants.push(getBlankDate())
	}

	if(dateDraft.preferredVariantIndex == index){
		dateDraft.preferredVariantIndex = 0
	} else if(dateDraft.preferredVariantIndex > index){
		dateDraft.preferredVariantIndex -= 1
	}

	if(dateDraft.selectedIndex > index){
		dateDraft.selectedIndex -= 1
	}

	dateDraft.selectedIndex = Math.min(dateDraft.selectedIndex, dateDraft.variants.length - 1)

	fillDateForm(dateDraft.variants[dateDraft.selectedIndex])
	renderDateList()
	syncDeceasedCheckbox()
}

// An impossible date keeps the dialog open and says why, otherwise for each side the empty entries are dropped, which is how a date is removed, the star follows its entry and falls back to the first when its entry was dropped, a list left empty removes the property, in which case the checkbox decides whether a death is still declared, and viewPerson redraws the lifespan and saves
function saveDate(event) {
	event.preventDefault()

	let person = persons[activeHistory.at(-1)]

	if(!person){
		return
	}

	let issue = syncDraftFromForm()

	if(issue != ``){
		showDateIssue(issue)

		return
	}

	keepDeceasedFlag()

	for(let kind of [`birth`, `death`]){
		let draft = dateDrafts[kind]
		let keptIndexes = draft.variants
			.map((date, index) => index)
			.filter((index) => !isDateEmpty(draft.variants[index]))

		if(keptIndexes.length == 0){
			delete person[kind]
		} else {
			person[kind] = {
				preferredVariantIndex : Math.max(keptIndexes.indexOf(draft.preferredVariantIndex), 0),
				variants : keptIndexes.map((index) => draft.variants[index])
			}
		}

		if(kind == `death`){
			person.isDeceased = keptIndexes.length == 0 && draft.isDeceased

			if(!person.isDeceased){
				delete person.isDeceased
			}
		}
	}

	closeDate()
	viewPerson()
}

// A name is a list of entered names because sources disagree, each entry is { firstName, lastName, nickname, birthName, links, note } with null for the first name, the last name and the note when they are not entered, nickname and birthName are only there when they were entered, and links being a list of web addresses, firstName is shown as the given name and lastName as the family name, the keys are the ones that names were always saved under, so files saved before nicknames and birth names still load as they are, preferredVariantIndex is the starred entry that is used everywhere the person is named, and every person has at least one entry
let nameDraft = {
	variants : [],
	preferredVariantIndex : 0,
	selectedIndex : 0
}

function getBlankName() {
	return {
		firstName : null,
		lastName : null,
		links : [],
		note : null
	}
}

// The arrow between the family name and the birth name, for a name that changed at a marriage, the family name goes to the birth name and the family name box is emptied and gets the focus, so the new surname can be typed at once, and when the birth name already has something in it the two are swapped, which also undoes a click that was not meant, nothing happens when the family name is empty, so an existing birth name is never lost, an input event is sent so the form that the boxes are in notices the change
function moveFamilyNameToBirthName(familyBoxId, birthBoxId) {
	let familyBox = document.getElementById(familyBoxId)
	let birthBox = document.getElementById(birthBoxId)
	let familyText = familyBox.value.trim()
	let birthText = birthBox.value.trim()

	if(familyText == ``){
		return
	}

	birthBox.value = familyText
	familyBox.value = birthText

	familyBox.focus()
	familyBox.dispatchEvent(new Event(`input`, { bubbles : true }))
}

// An entry is empty when nothing was typed in any of its four boxes
function isNameEmpty(name) {
	return !name.firstName && !name.lastName && !name.nickname && !name.birthName
}

// The name as one text, the given name, the nickname in single quotes and the family name, in that order, so John 'Chappie' Smith, a part that is not entered is left out, and this is the text that every list of names in the page is made from
function formatNameText(name) {
	return [name.firstName, name.nickname ? `'${name.nickname}'` : null, name.lastName].filter((part) => part).join(` `)
}

// A birth name only counts as one when it is different from the family name, without case, accents and extra spaces, so a woman who kept her name has none to show
function hasDistinctBirthName(name) {
	return Boolean(name.birthName) && normalizeNameText(name.birthName) != normalizeNameText(name.lastName ?? ``)
}

// The name with the birth name behind it when there is one to show, such as Jane 'Sunny' Smith (née Brown)
function formatNameTextWithBirth(name) {
	return `${formatNameText(name)}${hasDistinctBirthName(name) ? ` (n\u00e9e ${name.birthName})` : ``}`
}

// The name as html for the places that can show more than text, the nickname is a span, the family name is italic, and the birth name is a muted cue behind it when it is different from the family name, in brackets when asked to, a name that is empty is called Unnamed
function buildNameHtml(name, shouldBracketBirthName = false) {
	let nameHtml = [
		name.firstName ? escapeHtml(name.firstName) : ``,
		name.nickname ? `<span class="nickname">'${escapeHtml(name.nickname)}'</span>` : ``,
		name.lastName ? `<span class="familyName">${escapeHtml(name.lastName)}</span>` : ``
	].filter((part) => part != ``).join(` `)
	let birthNameText = `n\u00e9e ${escapeHtml(name.birthName ?? ``)}`

	return `${nameHtml || `Unnamed`}${hasDistinctBirthName(name) ? ` <span class="birthName">${shouldBracketBirthName ? `(${birthNameText})` : birthNameText}</span>` : ``}`
}

// Every part of a name that a search can find, the given name, the nickname, the family name and the birth name
function formatNameSearchText(name) {
	return [name.firstName, name.nickname, name.lastName, name.birthName].filter((part) => part).join(` `)
}

// The given name and the family name only, which is what tells one person from another when two pages are checked for being the same person, a nickname or a birth name does not make a different person
function formatNameKeyText(name) {
	return [name.firstName, name.lastName].filter((part) => part).join(` `)
}

// The entry that the person is named by, which is the starred one
function getPreferredName(person) {
	let field = person.names

	return field?.variants[field.preferredVariantIndex] ?? field?.variants[0] ?? getBlankName()
}

// The name as it is written on the page, in the recent menu and in the delete question, a person with no name text at all is called Unnamed so there is still something to click
function getNameLabel(person) {
	return formatNameText(getPreferredName(person)) || `Unnamed`
}

// Names saved before they could have sources were a first and a last name on the person, they become a list of one entry, and names that are saved with a single link get a list of links instead
function migrateNames(person) {
	if(person.names){
		for(let variant of Array.isArray(person.names.variants) ? person.names.variants : []){
			if(isPlainObject(variant)){
				migrateVariantLinks(variant)

				for(let key of [`nickname`, `birthName`]){
					if(typeof variant[key] == `string` && variant[key].trim() != ``){
						variant[key] = variant[key].trim()
					} else {
						delete variant[key]
					}
				}
			}
		}

		return
	}

	person.names = {
		preferredVariantIndex : 0,
		variants : [
			{
				firstName : person.firstName || null,
				lastName : person.lastName || null,
				links : [],
				note : null
			}
		]
	}

	delete person.firstName
	delete person.lastName
}

// A copy of the list for the dialog to work on, with one blank entry when there is nothing yet, and the selection on the starred entry
function getNameDraft(field) {
	let variants = (field?.variants ?? []).map((name) => ({ ...name, links : [...(name.links ?? [])] }))
	let preferredVariantIndex = field?.preferredVariantIndex ?? 0

	if(variants.length == 0){
		variants.push(getBlankName())
	}

	return {
		variants : variants,
		preferredVariantIndex : preferredVariantIndex,
		selectedIndex : Math.min(preferredVariantIndex, variants.length - 1)
	}
}

function readNameForm() {
	return {
		firstName : document.getElementById(`nameFirst`).value.trim(),
		nickname : document.getElementById(`nameNickname`).value.trim(),
		lastName : document.getElementById(`nameLast`).value.trim(),
		birthName : document.getElementById(`nameBirthName`).value.trim(),
		note : document.getElementById(`nameNote`).value.trim(),
		links : readDynamicLinks(`nameLinks`)
	}
}

function clearNameIssue() {
	document.getElementById(`nameIssue`).textContent = ``
}

function showNameIssue(issue) {
	document.getElementById(`nameIssue`).textContent = `\u26a0 ${issue}`
}

// The boxes always show the selected entry, an empty entry is allowed while editing and is dropped when the dialog is saved
function fillNameForm(name) {
	document.getElementById(`nameFirst`).value = name?.firstName ?? ``
	document.getElementById(`nameNickname`).value = name?.nickname ?? ``
	document.getElementById(`nameLast`).value = name?.lastName ?? ``
	document.getElementById(`nameBirthName`).value = name?.birthName ?? ``
	document.getElementById(`nameNote`).value = name?.note ?? ``

	renderDynamicLinks(`nameLinks`, name?.links ?? [], () => updateNameDialog())
	clearNameIssue()
}

// Writes the boxes into the selected entry, a name has no way to be impossible so this always works
function syncNameDraftFromForm() {
	let form = readNameForm()

	nameDraft.variants[nameDraft.selectedIndex] = {
		firstName : form.firstName == `` ? null : form.firstName,
		lastName : form.lastName == `` ? null : form.lastName,
		...(form.nickname == `` ? {} : { nickname : form.nickname }),
		...(form.birthName == `` ? {} : { birthName : form.birthName }),
		links : form.links,
		note : form.note == `` ? null : form.note
	}
}

// The optional note and links go on a second line of the entry, the note first
function buildNameEntryHtml(name, index) {
	let isEmpty = isNameEmpty(name)

	return `<div class="entry${index == nameDraft.selectedIndex ? ` selected` : ``}${isEmpty ? ` blank` : ``}" onclick="selectNameEntry(${index})"><span class="star" onclick="starNameEntry(event, ${index})">${index == nameDraft.preferredVariantIndex ? `\u2605` : `\u2606`}</span><span class="text">${isEmpty ? `New name` : escapeHtml(formatNameText(name))}</span><span class="meta"></span><span class="remove" onclick="removeNameEntry(event, ${index})">remove</span>${buildVariantExtraHtml(name)}</div>`
}

// The list of entered names is only shown once there is something to list, the star marks the entry the person is named by
function renderNameList() {
	let isOnlyBlank = nameDraft.variants.length == 1 && isNameEmpty(nameDraft.variants[0])

	document.getElementById(`nameList`).innerHTML = isOnlyBlank ? `` : `<div class="heading"><span>Entered names</span><span class="action" onclick="addAnotherName()">+ add another</span></div>${nameDraft.variants.map(buildNameEntryHtml).join(``)}`
}

// The dialog works on a copy of the list so Cancel throws every change away, it is only for the names of a person who exists, a new person is made in the new person dialog
function openNameDialog(title, draft) {
	nameDraft = draft

	document.getElementById(`nameTitle`).textContent = title

	fillNameForm(nameDraft.variants[nameDraft.selectedIndex])
	renderNameList()

	document.getElementById(`nameDialog`).showModal()
}

function editName() {
	let person = persons[activeHistory.at(-1)]

	if(!person){
		return
	}

	openNameDialog(`Name`, getNameDraft(person.names))
}

function closeName() {
	document.getElementById(`nameDialog`).close()
}

// Every keystroke keeps the selected entry and the list up to date
function updateNameDialog() {
	clearNameIssue()
	syncNameDraftFromForm()
	renderNameList()
}

function selectNameEntry(index) {
	syncNameDraftFromForm()

	nameDraft.selectedIndex = index

	fillNameForm(nameDraft.variants[index])
	renderNameList()
}

// A new blank entry is added and selected, unless the selected entry is already blank
function addAnotherName() {
	syncNameDraftFromForm()

	if(!isNameEmpty(nameDraft.variants[nameDraft.selectedIndex])){
		nameDraft.variants.push(getBlankName())
		nameDraft.selectedIndex = nameDraft.variants.length - 1
	}

	fillNameForm(nameDraft.variants[nameDraft.selectedIndex])
	renderNameList()
}

// The star is inside a row that selects itself when clicked, so the click is stopped from reaching the row
function starNameEntry(event, index) {
	event.stopPropagation()

	nameDraft.preferredVariantIndex = index

	renderNameList()
}

// Takes one entry out of the copy being edited, the star and the selection follow their entries when the ones before them move up, the star falls back to the first entry when its own entry is removed, and removing the last entry leaves one blank entry
function removeNameEntry(event, index) {
	event.stopPropagation()
	syncNameDraftFromForm()

	nameDraft.variants.splice(index, 1)

	if(nameDraft.variants.length == 0){
		nameDraft.variants.push(getBlankName())
	}

	if(nameDraft.preferredVariantIndex == index){
		nameDraft.preferredVariantIndex = 0
	} else if(nameDraft.preferredVariantIndex > index){
		nameDraft.preferredVariantIndex -= 1
	}

	if(nameDraft.selectedIndex > index){
		nameDraft.selectedIndex -= 1
	}

	nameDraft.selectedIndex = Math.min(nameDraft.selectedIndex, nameDraft.variants.length - 1)

	fillNameForm(nameDraft.variants[nameDraft.selectedIndex])
	renderNameList()
}

// The empty entries are dropped, the star follows its entry and falls back to the first when its entry was dropped, a person has to keep a name so the dialog stays open and says so
function saveName(event) {
	event.preventDefault()
	syncNameDraftFromForm()

	let keptIndexes = nameDraft.variants
		.map((name, index) => index)
		.filter((index) => !isNameEmpty(nameDraft.variants[index]))

	if(keptIndexes.length == 0){
		showNameIssue(`A person needs a name`)

		return
	}

	let nameWithoutMainPart = keptIndexes.find((index) => !nameDraft.variants[index].firstName && !nameDraft.variants[index].lastName)

	if(nameWithoutMainPart !== undefined){
		nameDraft.selectedIndex = nameWithoutMainPart

		fillNameForm(nameDraft.variants[nameWithoutMainPart])
		renderNameList()
		showNameIssue(`A name needs a given or family name`)

		return
	}

	let names = {
		preferredVariantIndex : Math.max(keptIndexes.indexOf(nameDraft.preferredVariantIndex), 0),
		variants : keptIndexes.map((index) => nameDraft.variants[index])
	}

	let person = persons[activeHistory.at(-1)]

	if(person){
		person.names = names
	}

	closeName()
	viewPerson()
}

// A gender is a list of entered values because sources disagree, each entry is { value, links, note } with null for every part that is not entered and links being a list of web addresses, value is one of the genderOptions, preferredVariantIndex is the starred entry that the person's page shows, and a person with no entered gender has no such property at all
let genderOptions = [
	{
		value : `male`,
		label : `Male`
	},
	{
		value : `female`,
		label : `Female`
	},
	{
		value : `non-binary`,
		label : `Non-Binary`
	}
]
let genderDraft = {
	variants : [],
	preferredVariantIndex : 0,
	selectedIndex : 0
}

function getBlankGender() {
	return {
		value : null,
		links : [],
		note : null
	}
}

function isGenderEmpty(gender) {
	return gender.value == null
}

// A value that is not one of the options, from a file that was edited by hand, is written as it is so nothing is hidden
function getGenderLabel(value) {
	return genderOptions.find((option) => option.value === value)?.label ?? `${value}`
}

// The entry that the person's page shows, which is the starred one, or null when nothing was entered
function getPreferredGender(person) {
	let field = person.gender

	if(!field || field.variants.length == 0){
		return null
	}

	return field.variants[field.preferredVariantIndex] ?? field.variants[0]
}

// The label is always there and a gender that was never entered shows a dash, clicking the line opens the dialog, which is set in index.html
function buildGenderHtml(person) {
	let gender = getPreferredGender(person)

	return `<span class="label">gender.</span>${gender ? escapeHtml(getGenderLabel(gender.value)) : `<span class="empty">\u2013</span>`}`
}

// The values are a row of small buttons, the chosen one is kept in a hidden box so the rest of the dialog can read it like any other box
function renderGenderValueChoices() {
	let chosenValue = document.getElementById(`genderValue`).value

	document.getElementById(`genderValueChoices`).innerHTML = genderOptions
		.map((option, index) => `<div class="choice${option.value === chosenValue ? ` selected` : ``}" onclick="chooseGenderValue(${index})">${option.label}</div>`)
		.join(``)
}

// Choosing the value that is already chosen clears it again
function chooseGenderValue(index) {
	let valueInput = document.getElementById(`genderValue`)

	valueInput.value = valueInput.value == genderOptions[index].value ? `` : genderOptions[index].value

	updateGenderDialog()
}

function readGenderForm() {
	return {
		value : document.getElementById(`genderValue`).value,
		note : document.getElementById(`genderNote`).value.trim(),
		links : readDynamicLinks(`genderLinks`)
	}
}

// The boxes always show the selected entry, an empty entry is allowed while editing and is dropped when the dialog is saved
function fillGenderForm(gender) {
	document.getElementById(`genderValue`).value = gender?.value ?? ``
	document.getElementById(`genderNote`).value = gender?.note ?? ``

	renderDynamicLinks(`genderLinks`, gender?.links ?? [], () => updateGenderDialog())
	renderGenderValueChoices()
}

// Writes the boxes into the selected entry, a gender has no way to be impossible so this always works
function syncGenderDraftFromForm() {
	let form = readGenderForm()

	genderDraft.variants[genderDraft.selectedIndex] = {
		value : form.value == `` ? null : form.value,
		links : form.links,
		note : form.note == `` ? null : form.note
	}
}

// The optional note and links go on a second line of the entry, the note first
function buildGenderEntryHtml(gender, index) {
	let isEmpty = isGenderEmpty(gender)

	return `<div class="entry${index == genderDraft.selectedIndex ? ` selected` : ``}${isEmpty ? ` blank` : ``}" onclick="selectGenderEntry(${index})"><span class="star" onclick="starGenderEntry(event, ${index})">${index == genderDraft.preferredVariantIndex ? `\u2605` : `\u2606`}</span><span class="text">${isEmpty ? `New gender` : escapeHtml(getGenderLabel(gender.value))}</span><span class="meta"></span><span class="remove" onclick="removeGenderEntry(event, ${index})">remove</span>${buildVariantExtraHtml(gender)}</div>`
}

// The list of entered genders is only shown once there is something to list, the star marks the entry the page will show
function renderGenderList() {
	let isOnlyBlank = genderDraft.variants.length == 1 && isGenderEmpty(genderDraft.variants[0])

	document.getElementById(`genderList`).innerHTML = isOnlyBlank ? `` : `<div class="heading"><span>Entered genders</span><span class="action" onclick="addAnotherGender()">+ add another</span></div>${genderDraft.variants.map(buildGenderEntryHtml).join(``)}`
}

// A copy of the list for the dialog to work on, with one blank entry when there is nothing yet, and the selection on the starred entry
function getGenderDraft(field) {
	let variants = (field?.variants ?? []).map((gender) => ({ ...gender, links : [...(gender.links ?? [])] }))
	let preferredVariantIndex = field?.preferredVariantIndex ?? 0

	if(variants.length == 0){
		variants.push(getBlankGender())
	}

	return {
		variants : variants,
		preferredVariantIndex : preferredVariantIndex,
		selectedIndex : Math.min(preferredVariantIndex, variants.length - 1)
	}
}

// The dialog works on a copy of the list so Cancel throws every change away
function editGender() {
	let person = persons[activeHistory.at(-1)]

	if(!person){
		return
	}

	genderDraft = getGenderDraft(person.gender)

	fillGenderForm(genderDraft.variants[genderDraft.selectedIndex])
	renderGenderList()

	document.getElementById(`genderDialog`).showModal()
}

function closeGender() {
	document.getElementById(`genderDialog`).close()
}

// Every keystroke and every choice keeps the selected entry and the list up to date
function updateGenderDialog() {
	syncGenderDraftFromForm()
	renderGenderValueChoices()
	renderGenderList()
}

function selectGenderEntry(index) {
	syncGenderDraftFromForm()

	genderDraft.selectedIndex = index

	fillGenderForm(genderDraft.variants[index])
	renderGenderList()
}

// A new blank entry is added and selected, unless the selected entry is already blank
function addAnotherGender() {
	syncGenderDraftFromForm()

	if(!isGenderEmpty(genderDraft.variants[genderDraft.selectedIndex])){
		genderDraft.variants.push(getBlankGender())
		genderDraft.selectedIndex = genderDraft.variants.length - 1
	}

	fillGenderForm(genderDraft.variants[genderDraft.selectedIndex])
	renderGenderList()
}

// The star is inside a row that selects itself when clicked, so the click is stopped from reaching the row
function starGenderEntry(event, index) {
	event.stopPropagation()

	genderDraft.preferredVariantIndex = index

	renderGenderList()
}

// Takes one entry out of the copy being edited, the star and the selection follow their entries when the ones before them move up, the star falls back to the first entry when its own entry is removed, and removing the last entry leaves one blank entry
function removeGenderEntry(event, index) {
	event.stopPropagation()
	syncGenderDraftFromForm()

	genderDraft.variants.splice(index, 1)

	if(genderDraft.variants.length == 0){
		genderDraft.variants.push(getBlankGender())
	}

	if(genderDraft.preferredVariantIndex == index){
		genderDraft.preferredVariantIndex = 0
	} else if(genderDraft.preferredVariantIndex > index){
		genderDraft.preferredVariantIndex -= 1
	}

	if(genderDraft.selectedIndex > index){
		genderDraft.selectedIndex -= 1
	}

	genderDraft.selectedIndex = Math.min(genderDraft.selectedIndex, genderDraft.variants.length - 1)

	fillGenderForm(genderDraft.variants[genderDraft.selectedIndex])
	renderGenderList()
}

// The empty entries are dropped, which is how a gender is removed, the star follows its entry and falls back to the first when its entry was dropped, a list left empty removes the property, and viewPerson redraws the page and saves
function saveGender(event) {
	event.preventDefault()
	syncGenderDraftFromForm()

	let person = persons[activeHistory.at(-1)]

	if(!person){
		return
	}

	let keptIndexes = genderDraft.variants
		.map((gender, index) => index)
		.filter((index) => !isGenderEmpty(genderDraft.variants[index]))

	if(keptIndexes.length == 0){
		delete person.gender
	} else {
		person.gender = {
			preferredVariantIndex : Math.max(keptIndexes.indexOf(genderDraft.preferredVariantIndex), 0),
			variants : keptIndexes.map((index) => genderDraft.variants[index])
		}
	}

	closeGender()
	viewPerson()
}

// A gender in a file that was edited by hand, or written by an older version, is made safe, a gender that is not a list of sources is dropped, a source whose value is not one of the options is dropped, the links and the note of the others are kept when they are valid and a single link of an older version becomes a list of one, a gender with no valid source left is dropped, and the star stays on its own source, or goes to the first when that source was dropped or the star was out of bounds
function sanitizeGender(person) {
	if(!isPlainObject(person.gender) || !Array.isArray(person.gender.variants)){
		delete person.gender

		return
	}

	let starredVariant = person.gender.variants[person.gender.preferredVariantIndex]
	let cleanedVariants = []
	let preferredVariantIndex = 0

	for(let variant of person.gender.variants){
		if(!isPlainObject(variant) || !genderOptions.some((option) => option.value === variant.value)){
			continue
		}

		if(variant === starredVariant){
			preferredVariantIndex = cleanedVariants.length
		}

		cleanedVariants.push({
			value : variant.value,
			links : sanitizeLinks(variant),
			note : typeof variant.note == `string` && variant.note != `` ? variant.note : null
		})
	}

	if(cleanedVariants.length == 0){
		delete person.gender

		return
	}

	person.gender = {
		preferredVariantIndex : preferredVariantIndex,
		variants : cleanedVariants
	}
}

// Export and import move everything in one JSON file that can be read and edited by hand, it holds the people and the history, tabs keep the file readable
function buildExportText() {
	return JSON.stringify(buildExportData(), null, `\t`)
}

// What goes into the file, the version is the shape the import accepts and the time is when the export was made
function buildExportData() {
	return {
		version : 1,
		exportedAt : new Date().toISOString(),
		persons : persons,
		activeHistory : activeHistory
	}
}

// The browser is asked to save the file as a download, the temporary address is released afterwards, but not at once because some browsers start reading it a moment after the click
function downloadBlob(blob, fileName) {
	let url = URL.createObjectURL(blob)
	let link = document.createElement(`a`)

	link.href = url
	link.download = fileName

	link.click()

	setTimeout(() => URL.revokeObjectURL(url), 10000)
}

function exportData() {
	let today = new Date()

	try {
		downloadBlob(new Blob([buildExportText()], { type : `application/json` }), `relation-index-${today.getFullYear()}-${`${today.getMonth() + 1}`.padStart(2, `0`)}-${`${today.getDate()}`.padStart(2, `0`)}.json`)

		markExported(today.toISOString())
	} catch(error) {
		window.alert(`The export could not be made. ${error.message}`)
	}
}

function isPlainObject(value) {
	return value !== null && typeof value == `object` && !Array.isArray(value)
}

// The checks are about the shape only, enough that the rest of the page can be trusted not to break on what is imported, the history is optional so older files are accepted, and so are the images of older files, which are ignored because the page no longer has images, older forms of names and dates are fine because they are converted afterwards
function validateImportData(data) {
	if(!isPlainObject(data)){
		throw new Error(`This file does not hold the data it should.`)
	}

	if(data.version !== 1){
		throw new Error(`This file was made by a different version of Relation Index (version ${data.version}).`)
	}

	if(!isPlainObject(data.persons)){
		throw new Error(`This file does not hold the people it should.`)
	}

	if(data.activeHistory !== undefined && !Array.isArray(data.activeHistory)){
		throw new Error(`The history in this file is not valid.`)
	}

	for(let [personId, person] of Object.entries(data.persons)){
		if(!/^\d+$/.test(personId) || !isPlainObject(person)){
			throw new Error(`Person ${personId} in this file is not valid.`)
		}
	}
}

// Names are compared without case, accents and extra spaces, so Zoe and ZOË match
function normalizeNameText(text) {
	return `${text ?? ``}`.normalize(`NFD`).replace(/[\u0300-\u036f]/g, ``).toLowerCase().replace(/\s+/g, ` `).trim()
}

// A person saved before names were lists still has firstName and lastName on the person itself, so both forms are understood
function getPersonNameEntries(person) {
	if(Array.isArray(person.names?.variants)){
		return person.names.variants
	}

	return person.firstName || person.lastName ? [person] : []
}

function getPersonNameKeys(person) {
	return new Set(getPersonNameEntries(person).map((entry) => normalizeNameText(`${entry.firstName ?? ``} ${entry.lastName ?? ``}`)).filter((key) => key != ``))
}

// Every year entered for a birth or a death, a date saved before dates were lists is one date on the person
function getPersonYears(person, kind) {
	let source = person[kind]
	let variants = Array.isArray(source?.variants) ? source.variants : source ? [source] : []

	return new Set(variants.map((variant) => variant.year).filter((year) => year != null))
}

// Two people are compared by their years only when both have one, if they share a year they agree, if not they disagree, and if either has none nothing can be said
function compareYears(existingYears, importedYears) {
	if(existingYears.size == 0 || importedYears.size == 0){
		return `unknown`
	}

	return [...importedYears].some((year) => existingYears.has(year)) ? `same` : `differs`
}

function describeCount(count, singular, plural) {
	return `${count} ${count == 1 ? singular : plural}`
}

// How long ago something happened, in words, a long time ago is a date, so it stays correct and short, and a clock that is a little off never gives a negative time
function formatTimeAgo(isoText, now = new Date()) {
	let date = new Date(isoText)
	let minutes = Math.floor((now - date) / 60000)

	if(isNaN(minutes)){
		return ``
	}

	if(minutes < 1){
		return `just now`
	}

	if(minutes < 60){
		return `${minutes} min ago`
	}

	if(minutes < 1440){
		let hours = Math.floor(minutes / 60)

		return `${hours} ${hours == 1 ? `hour` : `hours`} ago`
	}

	if(minutes < 2880){
		return `yesterday`
	}

	if(minutes < 43200){
		return `${Math.floor(minutes / 1440)} days ago`
	}

	return `on ${date.getDate()} ${monthNames[date.getMonth()]} ${date.getFullYear()}`
}

// Called after every save, a change is a save that altered the people, saving only the history of viewed people is not a change, the count is kept until the next export so it survives closing the page, the first change to an empty browser is also when the database counts as created, and every change is the time of the last change
function countChangesSinceLastSave() {
	let dataText = JSON.stringify(persons)

	if(savedDataText !== null && dataText !== savedDataText){
		exportState.changeCount += 1

		if(!exportState.loadedAt){
			exportState.loadedAt = new Date().toISOString()
			exportState.loadedSource = `created`
		}

		exportState.lastChangedAt = new Date().toISOString()

		localStorage.setItem(`exportState`, JSON.stringify(exportState))
	}

	savedDataText = dataText

	updateExportNote()
}

// The data as it is stored at the start, so the first save after loading is compared with it and not counted as a change
function rememberSavedData() {
	savedDataText = JSON.stringify(persons)
}

// Remembers that an export was made at this time, and starts counting again from nothing, where the database came from and when it last changed stay as they are
function markExported(exportedAt) {
	exportState = {
		...exportState,
		exportedAt : exportedAt,
		changeCount : 0
	}

	localStorage.setItem(`exportState`, JSON.stringify(exportState))

	updateExportNote()
}

// After an import the data is the file, so the last export is the date of the file if it has one, nothing has changed since, and the database was loaded just now
function markImported(exportedAt) {
	let fileDate = new Date(exportedAt)

	exportState = {
		exportedAt : isNaN(fileDate) ? null : fileDate.toISOString(),
		changeCount : 0,
		loadedAt : new Date().toISOString(),
		loadedSource : `imported`,
		lastChangedAt : null
	}

	localStorage.setItem(`exportState`, JSON.stringify(exportState))

	updateExportNote()
}

// The note under the Export button only shows while the mouse is on the button, it says when the last export was and how many changes have been made since and it is always grey, the warning is the colour of the Export icon instead, so it can be seen without hovering, amber from the first change and red from exportUrgentChangeCount changes, because that much work would be lost if the browser lost its storage, an empty browser that never exported has nothing to say
function updateExportNote() {
	let exportElement = document.getElementById(`export`)
	let noteElement = document.getElementById(`exportNote`)
	let hasData = Object.keys(persons).length > 0

	exportElement.classList.toggle(`hasChanges`, exportState.changeCount >= 1 && exportState.changeCount < exportUrgentChangeCount)
	exportElement.classList.toggle(`urgentBackup`, exportState.changeCount >= exportUrgentChangeCount)

	if(!hasData && !exportState.exportedAt){
		noteElement.textContent = ``

		return
	}

	noteElement.textContent = `${exportState.exportedAt ? `Last exported ${formatTimeAgo(exportState.exportedAt)}` : `Never exported`}${exportState.changeCount > 0 ? ` \u00b7 ${describeCount(exportState.changeCount, `change`, `changes`)}` : ``}`
}

// Import opens this dialog before anything else, it says what is in the browser now, where it came from and how long ago it last changed, so nobody replaces their data without seeing what would be lost, Export first is only offered when there is something to lose
function openImportDialog() {
	let personCount = Object.keys(persons).length
	let hasData = personCount > 0
	let rows = [
		`<div>${describeCount(personCount, `person`, `people`)} loaded in this browser</div>`
	]

	if(exportState.loadedAt && exportState.loadedSource == `imported`){
		rows.push(`<div class="fine">Database loaded ${formatTimeAgo(exportState.loadedAt)}</div>`)
	}

	if(exportState.loadedAt && exportState.loadedSource == `created`){
		rows.push(`<div class="fine">Database created ${formatTimeAgo(exportState.loadedAt)}</div>`)
	}

	if(exportState.lastChangedAt){
		rows.push(`<div class="fine">Last changed ${formatTimeAgo(exportState.lastChangedAt)}</div>`)
	}

	if(hasData){
		rows.push(`<div class="warning">Importing replaces everything that is here.</div>`)
	}

	document.getElementById(`importSummary`).innerHTML = rows.join(``)
	document.getElementById(`importIssue`).textContent = ``
	document.getElementById(`importExportFirst`).hidden = !hasData
	document.getElementById(`importChoose`).classList.toggle(`replace`, hasData)

	if(!document.getElementById(`importDialog`).open){
		document.getElementById(`importDialog`).showModal()
	}
}

function closeImportDialog() {
	document.getElementById(`importDialog`).close()
}

function chooseImportFile() {
	document.getElementById(`importInput`).click()
}

// The file is read and checked completely before anything in the page is changed, so a damaged file never does harm, a problem is shown in the dialog, which stays open so another file can be chosen
async function readImportFile(event) {
	let file = event.target.files[0]

	event.target.value = ``

	if(!file){
		return
	}

	try {
		let data

		try {
			data = JSON.parse(await file.text())
		} catch {
			throw new Error(`This file could not be read, it is not valid JSON, only a JSON file made by Export can be imported.`)
		}

		validateImportData(data)
		applyImport(data)
	} catch(error) {
		document.getElementById(`importIssue`).textContent = `\u26a0 ${error.message}`
	}
}

// Pictures were part of the page once, a person saved or exported then still carries the id and the crop of a profile picture, which mean nothing now
function removeLegacyImageData(person) {
	delete person.profileImageId
	delete person.profileCrop
}

// Replaces everything at once, if the browser has no room to save the new data the old data is put back, any images in the file are ignored
function applyImport(data) {
	let previousPersons = persons
	let previousHistory = activeHistory

	persons = data.persons
	activeHistory = (Array.isArray(data.activeHistory) ? data.activeHistory : []).map(Number).filter((personId) => persons[personId])

	Object.values(persons).forEach(migrateDates)
	Object.values(persons).forEach(migrateNames)
	Object.values(persons).forEach(sanitizeGender)
	Object.values(persons).forEach(removeLegacyImageData)
	Object.values(persons).forEach(sanitizeRelations)
	Object.values(persons).forEach(sanitizePlaces)
	Object.values(persons).forEach(sanitizeLifeEvents)

	if(typeof rebuildPlainTextRelationIndex == `function`){
		rebuildPlainTextRelationIndex()
	}

	try {
		saveData()
	} catch {
		persons = previousPersons
		activeHistory = previousHistory

		saveData()

		throw new Error(`This browser has no room left to save the people.`)
	}

	markImported(data.exportedAt)
	rememberSavedData()

	closeImportDialog()
	viewPerson()
}

// Dates and names saved in their old forms are turned into lists, a single link of an older version becomes a list of links and the source orders that are not used any more are dropped, the profile picture ids and crops of the time when the page had pictures are dropped, and so are the pictures themselves, which were kept in localStorage and in an IndexedDB database, relations are made safe and the list of plain text relatives is built, and the person on screen before the refresh is shown again, the directory of all people is shown when the history is empty, this is a function because relations.js is read after this file and calls it when it is ready, the first drawing of a person needs the relations
function startApp() {
	Object.values(persons).forEach(migrateDates)
	Object.values(persons).forEach(migrateNames)
	Object.values(persons).forEach(sanitizeGender)
	Object.values(persons).forEach(removeLegacyImageData)
	Object.values(persons).forEach(sanitizeRelations)
	Object.values(persons).forEach(sanitizePlaces)
	Object.values(persons).forEach(sanitizeLifeEvents)
	localStorage.removeItem(`images`)
	indexedDB.deleteDatabase(`relationIndexImages`)
	rebuildPlainTextRelationIndex()
	rememberSavedData()
	viewPerson()
	updateExportNote()
	setInterval(updateExportNote, 60000)?.unref?.()
	document.getElementById(`search`).addEventListener(`blur`, closeSearch)
}
