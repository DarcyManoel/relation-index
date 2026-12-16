let persons = appStorage.get(`persons`) || {}

// The history is the list of viewed people with the active person last, it is saved as well so a refresh brings back the same person and deleting still falls back to the one viewed before, ids of people that no longer exist are dropped when it is loaded
let activeHistory = (appStorage.get(`activeHistory`) || []).filter((id) => persons[id])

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
	appStorage.set(`persons`, persons)
	appStorage.set(`activeHistory`, activeHistory)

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

	let removedPhotoIds = (persons[id].photos ?? []).map((photo) => photo.id)

	delete persons[id]

	deleteUnreferencedPhotos(removedPhotoIds)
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
		openDirectory()

		return
	}

	if(activeHistory.at(-1) !== id){
		activeHistory.push(id)
	}

	setDirectoryVisible(false)
	saveData()
	updateRecentMenu()

	document.getElementById(`name`).innerHTML = `<span class="rename" title="${escapeHtml(getNameLabel(person))}" onclick="editName()">${buildNameHtml(getPreferredName(person))}</span>`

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

	// The family timeline is the bottom-left island, its names come after the relations of the top island, Enter on a name opens that person
	targets.push(...document.querySelectorAll(`#timeline .barLabel`))

	// The life events are the bottom-right island and come after the family timeline, first the Add Event heading and then every event that is shown, which depends on the filter, and Up from the heading goes back to the end of the family timeline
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

	for(let element of document.querySelectorAll(`#timeline .hovered`)){
		element.classList.remove(`hovered`)
	}

	if(target.matches(`#timeline .barLabel`)){
		document.querySelector(`#timeline .row[data-index="${target.dataset.index}"]`)?.classList.add(`hovered`)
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
		} else if(element.closest(`#timeline`)){
			openProfileFocus(element)
		} else {
			openRelationsDialog(element.closest(`.role`).dataset.role)
		}
	}
}

// What Enter does on the place that has the focus, an entry with a page opens that page, an entry with no page, which is plain text or the dash of an empty list, opens the relations dialog on its list, and everywhere else it is the same as E
function openProfileFocus(element) {
	if(element.closest(`#lifeEvents`)){
		openLifeEventFocus(element)
	} else if(element.closest(`#timeline`)){
		let timelinePersonId = Number(element.dataset.personId)

		if(persons[timelinePersonId] && timelinePersonId != activeHistory.at(-1)){
			focusFirstRelationOnLoad = true

			viewPerson(timelinePersonId)
		}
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

// A cross-reference under the birth name of a person, the given name, the nickname, the birth name and where the person is listed, such as Jane (née Brown) → see Smith, it is muted, it has no badge or labels, and clicking it opens the same page
function buildDirectoryReferenceHtml(entry) {
	let name = getPreferredName(entry.person)
	let givenText = [name.firstName, name.nickname ? `'${name.nickname}'` : null].filter((part) => part).join(` `)

	return `<div class="person reference" data-person-id="${entry.personId}" onclick="viewPerson(${entry.personId})"><span class="info"><span class="name">${escapeHtml(`${givenText ? `${givenText} ` : ``}(n\u00e9e ${name.birthName}) \u2192 see ${name.lastName || `No family name`}`)}</span></span></div>`
}

function buildDirectoryGroupHtml(group) {
	return `<div class="group" data-group-key="${escapeHtml(group.groupKey)}"><div class="heading">${escapeHtml(group.title)}</div><div class="people">${group.entries.map(buildDirectoryPersonHtml).join(``)}</div></div>`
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
			let datedParts = customEvent.date ? [[customEvent.title, customEvent.date]] : []

			if(customEvent.endDate){
				datedParts.push([customEvent.endTitle ?? customEvent.title, customEvent.endDate])
			}

			for(let [partTitle, partDate] of datedParts){
				if(customBirthYear != null && partDate.year < customBirthYear){
					items.push(buildAuditItem(personId, `dateAnomalies`, `Event \u201c${partTitle}\u201d (${partDate.year}) is before birth (${customBirthYear}).`))
				}

				if(customDeathYear != null && partDate.year > customDeathYear){
					items.push(buildAuditItem(personId, `dateAnomalies`, `Event \u201c${partTitle}\u201d (${partDate.year}) is after death (${customDeathYear}).`))
				}
			}

			if(customEvent.date && customEvent.endDate && compareAuditDates(customEvent.endDate, customEvent.date) < 0){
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

		for(let place of getPlaceEntries(person)){
			let placeKey = normalizeNameText(place.name)
			let closePlaces = similarPlaces.get(placeKey)

			if(!closePlaces || seenKeys.has(placeKey)){
				continue
			}

			seenKeys.add(placeKey)

			let closePlaceTexts = closePlaces.slice(0, 3).map((closePlace) => `\u201c${closePlace.name}\u201d (${describeCount(closePlace.personCount, `person`, `people`)})`)
			let moreText = closePlaces.length > 3 ? ` and ${closePlaces.length - 3} more` : ``

			items.push(buildAuditItem(personId, `places`, `\u201c${place.name}\u201d is close to ${closePlaceTexts.join(`, `)}${moreText}.`, null, place.eventId))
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

// One row of the audit
function buildAuditRowHtml(item, index) {
	let person = persons[item.personId]
	let genderValue = getPreferredGender(person)?.value ?? `unknown`
	let categoryLabel = auditCategories[getAuditCategoryIndex(item)].label

	return `<div class="row" onclick="openAuditItem(${index})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="top"><span class="name">${escapeHtml(getNameLabel(person))}${buildPersonCueHtml(person)}</span><span class="tag">${escapeHtml(categoryLabel)}</span></span><span class="issue">${escapeHtml(item.description)}</span></span></div>`
}

// The uncited claims, only what is written down and has nothing to back it, a recorded birth or death date, a life event, and a relation that was typed in, nothing about the shape of the tree, a claim is { personId, kindKey, label, text, eventId, role, otherId }, they are looked for again each time the dialog is drawn, so nothing is saved and a claim leaves the list as soon as a source is added to it
let uncitedClaimKinds = [
	{
		key : `all`,
		label : `All`
	},
	{
		key : `dates`,
		label : `Dates`
	},
	{
		key : `events`,
		label : `Life Events`
	},
	{
		key : `relations`,
		label : `Relations`
	}
]
let uncitedClaimKindKey = `all`
let uncitedShownClaims = []

// A source list has a source when at least one of its entries has text
function hasUncitedSource(noteText) {
	return splitSourceEntryTexts(noteText).length > 0
}

// A recorded birth or death date counts when no date of the same kind has a source, and no life event Born or Died does either, since a source of that event backs the date, the date that is named is the starred one when it has a year
function getUncitedDateClaims(personId, person) {
	let claims = []

	for(let [kind, label, eventKind] of [[`birth`, `Birth date`, `born`], [`death`, `Death date`, `died`]]){
		let variants = (person[kind]?.variants ?? []).filter((variant) => variant.year != null)

		if(variants.length == 0 || variants.some((variant) => hasUncitedSource(variant.note)) || (person.customEvents ?? []).some((event) => getEventPlaceKind(event) == eventKind && hasUncitedSource(event.note))){
			continue
		}

		let preferredDate = getPreferredDate(person, kind)

		claims.push({
			personId : personId,
			kindKey : `dates`,
			label : label,
			text : formatDateText(preferredDate?.year == null ? variants[0] : preferredDate)
		})
	}

	return claims
}

// Every life event with no source entry, a place of a life is one of them, the summary is the title, the place and the date
function getUncitedEventClaims(personId, person) {
	return (person.customEvents ?? [])
		.filter((event) => !hasUncitedSource(event.note))
		.map((event) => ({
			personId : personId,
			kindKey : `events`,
			label : `Life event`,
			text : [
				event.title || `Untitled`,
				event.place || null,
				event.date ? `${formatDateText(event.date)}${event.endDate && !event.endTitle ? ` \u2013 ${formatDateText(event.endDate)}` : ``}` : event.endDate ? `until ${formatDateText(event.endDate)}` : `Date unknown`
			].filter((part) => part).join(` \u00b7 `),
			eventId : event.id
		}))
}

// The relations that a person typed in and that have no source entry, a relation that the page only worked out is skipped, and so is a link that was taken away, a link is written on both people, so the pair is one claim, it is kept under the person with the lower id, and either person can be opened from it, a pair counts as cited when any of the typed links of the pair has a source
function getUncitedRelationClaims() {
	let pairs = new Map()

	for(let [personKey, person] of Object.entries(persons)){
		let ownerId = Number(personKey)

		for(let role of relationRoles){
			for(let entry of person.relations?.[role] ?? []){
				if(!isRenderableRelationEntry(entry) || !Array.isArray(entry.variants)){
					continue
				}

				let manualVariants = getManualVariants(entry)

				if(manualVariants.length == 0){
					continue
				}

				let otherId = entry.personId == null ? null : Number(entry.personId)
				let pairKey = otherId == null ? `text:${ownerId}:${role}:${normalizeNameText(entry.text)}` : role == `parents` ? `parent:${otherId}:${ownerId}` : role == `children` ? `parent:${ownerId}:${otherId}` : `${role}:${Math.min(ownerId, otherId)}:${Math.max(ownerId, otherId)}`

				if(!pairs.has(pairKey)){
					pairs.set(pairKey, {
						isCited : false,
						sides : []
					})
				}

				let pair = pairs.get(pairKey)

				pair.isCited = pair.isCited || manualVariants.some((variant) => hasUncitedSource(variant.note))

				pair.sides.push({
					ownerId : ownerId,
					role : role,
					otherId : otherId,
					otherText : entry.text ?? null
				})
			}
		}
	}

	return [...pairs.values()]
		.filter((pair) => !pair.isCited)
		.map((pair) => {
			let side = [...pair.sides].sort((firstSide, secondSide) => firstSide.ownerId - secondSide.ownerId)[0]

			return {
				personId : side.ownerId,
				kindKey : `relations`,
				label : `Relation`,
				role : side.role,
				otherId : side.otherId,
				text : side.otherText
			}
		})
}

// Everything uncited, in the order of the names of the people, then dates, life events and relations, so the list never jumps around between two drawings
function scanUncitedClaims() {
	let kindOrder = [`dates`, `events`, `relations`]
	let claims = Object.entries(persons).flatMap(([personKey, person]) => [...getUncitedDateClaims(Number(personKey), person), ...getUncitedEventClaims(Number(personKey), person)])

	return [...claims, ...getUncitedRelationClaims()].sort((firstClaim, secondClaim) => getNameLabel(persons[firstClaim.personId]).localeCompare(getNameLabel(persons[secondClaim.personId])) || firstClaim.personId - secondClaim.personId || kindOrder.indexOf(firstClaim.kindKey) - kindOrder.indexOf(secondClaim.kindKey))
}

// The years of a person as 1882\u20131954, b. 1882 or d. 1954, nothing when there are none
function getUncitedLifespanText(person) {
	let birthYear = getPreferredDate(person, `birth`)?.year
	let deathYear = getPreferredDate(person, `death`)?.year

	if(birthYear != null && deathYear != null){
		return `${birthYear}\u2013${deathYear}`
	}

	return birthYear != null ? `b. ${birthYear}` : deathYear != null ? `d. ${deathYear}` : ``
}

// Every part of every name of a person, which is what the text filter looks in, the given name, the nickname, the family name and the birth name
function getUncitedSearchText(personId) {
	return normalizeNameText(personId == null || !persons[personId] ? `` : getPersonNameEntries(persons[personId]).map(formatNameSearchText).join(` `))
}

// A person as the lists write them, the name with the nickname in quotes and the birth name in brackets
function buildUncitedPersonHtml(person) {
	return buildNameHtml(getPreferredName(person), true)
}

function buildUncitedClaimHtml(claim, index) {
	let textHtml = escapeHtml(claim.text ?? ``)

	if(claim.kindKey == `relations`){
		let otherHtml = claim.otherId != null && persons[claim.otherId] ? `<span class="otherPerson" onclick="event.stopPropagation(); openUncitedClaim(${index}, true)">${buildUncitedPersonHtml(persons[claim.otherId])}${getUncitedLifespanText(persons[claim.otherId]) == `` ? `` : ` <span class="lifespanCue">${escapeHtml(getUncitedLifespanText(persons[claim.otherId]))}</span>`}</span>` : escapeHtml(claim.text ?? ``)

		textHtml = `${escapeHtml(relationRoleSingularLabels[claim.role])}: ${otherHtml}`
	}

	return `<div class="claim" onclick="openUncitedClaim(${index})"><span class="tag">${escapeHtml(claim.label)}</span><span class="summary">${textHtml}</span></div>`
}

// The section, the claims are filtered by the text and by the kind, the number in the heading is the number that the list shows, the pills show how many each kind has for the text, and the people are in groups
function renderUncitedClaims() {
	let filterText = normalizeNameText(document.getElementById(`uncitedFilterText`).value)
	let textClaims = scanUncitedClaims().filter((claim) => filterText == `` || getUncitedSearchText(claim.personId).includes(filterText) || getUncitedSearchText(claim.otherId).includes(filterText))

	uncitedShownClaims = textClaims.filter((claim) => uncitedClaimKindKey == `all` || claim.kindKey == uncitedClaimKindKey)

	document.getElementById(`uncitedCount`).textContent = uncitedShownClaims.length
	document.getElementById(`uncitedKindFilters`).innerHTML = uncitedClaimKinds
		.map((kind) => `<div class="choice${kind.key == uncitedClaimKindKey ? ` selected` : ``}" onclick="setUncitedClaimKind('${kind.key}')">${kind.label} ${kind.key == `all` ? textClaims.length : textClaims.filter((claim) => claim.kindKey == kind.key).length}</div>`)
		.join(``)

	let groupsHtml = ``
	let lastPersonId = null

	uncitedShownClaims.forEach((claim, index) => {
		if(claim.personId !== lastPersonId){
			let person = persons[claim.personId]
			let genderValue = getPreferredGender(person)?.value ?? `unknown`
			let lifespanText = getUncitedLifespanText(person)

			groupsHtml += `${lastPersonId === null ? `` : `</div>`}<div class="uncitedGroup"><div class="row" onclick="openUncitedPerson(${claim.personId})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="top"><span class="name">${buildUncitedPersonHtml(person)}</span></span>${lifespanText == `` ? `` : `<span class="issue">${escapeHtml(lifespanText)}</span>`}</span></div>`
			lastPersonId = claim.personId
		}

		groupsHtml += buildUncitedClaimHtml(claim, index)
	})

	document.getElementById(`uncitedList`).innerHTML = uncitedShownClaims.length == 0 ? `<div class="none">${filterText == `` && uncitedClaimKindKey == `all` ? `Every date, life event and relation has a source.` : `Nothing matches here.`}</div>` : `${groupsHtml}</div>`
}

function setUncitedClaimKind(kindKey) {
	uncitedClaimKindKey = kindKey

	renderUncitedClaims()
}

// The dialog closes and the person is opened, nothing else is switched on, the edit mode stays as it is, and the page scrolls to the place of the claim, the life event, the relations or the dates, so it is in view once the edit mode and the session source are turned on
function openUncitedPerson(personId, scrollKindKey = null, eventId = null) {
	if(!persons[personId]){
		return
	}

	closeAudit()
	viewPerson(personId)

	if(scrollKindKey === null){
		return
	}

	setTimeout(() => {
		let targetElement = scrollKindKey == `events` ? [...document.querySelectorAll(`#lifeEvents [data-custom-event-id]`)].find((element) => element.dataset.customEventId == eventId) ?? document.getElementById(`lifeEvents`) : document.getElementById(scrollKindKey == `relations` ? `relations` : `lifespan`)

		targetElement?.scrollIntoView({
			behavior : `smooth`,
			block : `center`
		})
	}, 60)
}

function openUncitedClaim(index, isOtherPerson = false) {
	let claim = uncitedShownClaims[index]

	if(!claim){
		return
	}

	openUncitedPerson(isOtherPerson ? claim.otherId : claim.personId, claim.kindKey, isOtherPerson ? null : claim.eventId)
}

// The list is drawn again when something is saved while the audit is open, so a claim that got a source drops out of the queue and the count follows
let originalSaveDataForUncitedClaims = saveData

saveData = (...saveArguments) => {
	let result = originalSaveDataForUncitedClaims(...saveArguments)

	if(document.getElementById(`auditDialog`)?.open){
		renderAudit()
	}

	return result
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

	renderUncitedClaims()
}

function openAudit() {
	auditCategoryKey = `all`
	uncitedClaimKindKey = `all`
	document.getElementById(`uncitedFilterText`).value = ``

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

	// A place of the audit is a life event with a place, the id of that event is kept in placeIndex, so the dialog of the event opens on it
	if(item.placeIndex != null){
		openLifeEventDialog(item.placeIndex)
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

// The place of the birth and the place of the death are typed in the same dialog, each side keeps its own text, and they are written to the events titled Born and Died when the dialog is saved
let datePlaces = {
	birth : ``,
	death : ``
}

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

// The second line of an entry holds the source and nothing else, a mention is a link to the person and a web address is a link to the site, all of it escaped like the note of a person
function buildVariantExtraHtml(variant) {
	return variant.note ? `<span class="extra">${buildNoteHtml(variant.note, variant.sourceEntries)}</span>` : ``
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

	setSourceListEntries(document.getElementById(`dateNote`), date?.baselineEntries ?? [])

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
		...getDraftSourceCarry(dateDraft.variants[dateDraft.selectedIndex]),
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
	let variants = prepareDraftSourceBaselines((field?.variants ?? []).map((date) => ({ ...date, links : [...(date.links ?? [])] })))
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

	document.getElementById(`datePlace`).value = datePlaces[kind] ?? ``
	document.getElementById(`datePlaceSuggestions`).innerHTML = ``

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
	datePlaces = {
		birth : getAnchorPlaceText(person, `born`),
		death : getAnchorPlaceText(person, `died`)
	}

	showDateKind(kind)

	document.getElementById(`dateDialog`).showModal()
}

function closeDate() {
	document.getElementById(`dateDialog`).close()
}

// Every keystroke keeps the selected entry, the list and the checkbox up to date, an impossible date simply is not written until it is fixed
function updateDateDialog() {
	clearDateIssue()

	datePlaces[editedDateKind] = document.getElementById(`datePlace`).value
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

		finishDraftSourceStamps(draft.variants, document.getElementById(`dateNote`))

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

	setAnchorPlace(person, `born`, datePlaces.birth)
	setAnchorPlace(person, `died`, datePlaces.death)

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
	let variants = prepareDraftSourceBaselines((field?.variants ?? []).map((name) => ({ ...name, links : [...(name.links ?? [])] })))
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

	setSourceListEntries(document.getElementById(`nameNote`), name?.baselineEntries ?? [])

	renderDynamicLinks(`nameLinks`, name?.links ?? [], () => updateNameDialog())
	clearNameIssue()
}

// Writes the boxes into the selected entry, a name has no way to be impossible so this always works
function syncNameDraftFromForm() {
	let form = readNameForm()

	nameDraft.variants[nameDraft.selectedIndex] = {
		...getDraftSourceCarry(nameDraft.variants[nameDraft.selectedIndex]),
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

	finishDraftSourceStamps(nameDraft.variants, document.getElementById(`nameNote`))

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

	setSourceListEntries(document.getElementById(`genderNote`), gender?.baselineEntries ?? [])

	renderDynamicLinks(`genderLinks`, gender?.links ?? [], () => updateGenderDialog())
	renderGenderValueChoices()
}

// Writes the boxes into the selected entry, a gender has no way to be impossible so this always works
function syncGenderDraftFromForm() {
	let form = readGenderForm()

	genderDraft.variants[genderDraft.selectedIndex] = {
		...getDraftSourceCarry(genderDraft.variants[genderDraft.selectedIndex]),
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
	let variants = prepareDraftSourceBaselines((field?.variants ?? []).map((gender) => ({ ...gender, links : [...(gender.links ?? [])] })))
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

	finishDraftSourceStamps(genderDraft.variants, document.getElementById(`genderNote`))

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
			note : typeof variant.note == `string` && variant.note != `` ? variant.note : null,
			...(typeof variant.note == `string` && variant.note != `` ? buildSourceEntriesField(variant.note, variant.sourceEntries, variant.sourceAddedAt) : {})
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
		rows.push(`<div class="warning">Replacing deletes everything that is here. Merging keeps it and asks about every change to a person who is already here.</div>`)
	}

	document.getElementById(`importSummary`).innerHTML = rows.join(``)
	document.getElementById(`importIssue`).textContent = ``
	document.getElementById(`importExportFirst`).hidden = !hasData
	document.getElementById(`importChoose`).classList.toggle(`replace`, hasData)
	document.getElementById(`importChoose`).textContent = hasData ? `Replace with file` : `Choose file`
	document.getElementById(`importMerge`).hidden = !hasData

	if(!document.getElementById(`importDialog`).open){
		document.getElementById(`importDialog`).showModal()
	}
}

function closeImportDialog() {
	document.getElementById(`importDialog`).close()
}

function chooseImportFile(mode = `replace`) {
	importMode = mode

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
		let data = await readImportSource(file)

		if(importMode == `merge`){
			closeImportDialog()

			await startMerge(data)

			return
		}

		let previousPhotoIds = collectPhotoIds(persons)

		await writeImportedMedia(data.mediaBlobs)

		applyImport(data)

		await deleteUnreferencedPhotos(previousPhotoIds)
	} catch(error) {
		document.getElementById(`importIssue`).textContent = `\u26a0 ${error.message}`
	}
}

// Pictures were part of the page once, a person saved or exported then still carries the id and the crop of a profile picture, which mean nothing now
function removeLegacyImageData(person) {
	delete person.profileImageId
	delete person.profileCrop

	// The photos of the person are made safe in the same step
	sanitizePhotos(person)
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

// Dates and names saved in their old forms are turned into lists, a single link of an older version becomes a list of links and the source orders that are not used any more are dropped, the profile picture ids and crops of the time when the page had pictures are dropped, and so are the pictures themselves, which were kept in localStorage and in an IndexedDB database, relations are made safe and the list of plain text relatives is built, and the person on screen before the refresh is shown again, the directory of all people is shown when the history is empty, this is a function because the last lines of relations.js call it when every file has been read, the first drawing of a person needs the relations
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

// A general note on a person, the note holds its links as sources, this part comes before the parts that wrap it, because the first drawing of the remembered person already needs it, the person is { note : `...` }, it is not there when it is empty

// The person that the edit dialog is about
let personDetailsPersonId = null

// Makes the note of a person safe, the note is trimmed and a note with nothing in it is not kept, the links of an older version are moved into the note as sources, and the tags that an older backup may still have are dropped, tags are no longer a feature, so they are ignored and never break an import
function sanitizePersonExtras(person) {
	delete person.tags

	migrateLegacyLinksToSources(person)

	let noteText = typeof person.note == `string` ? person.note.replace(/\r\n/g, `\n`).trim() : ``

	if(noteText != ``){
		person.note = noteText
	} else {
		delete person.note
	}

	// The one moment of the whole note of the previous version goes onto its last line, and only lines that still exist keep a moment
	let noteEntriesField = buildSourceEntriesField(noteText, person.noteSourceEntries, person.noteSourceAddedAt, true, `noteSourceEntries`)

	delete person.noteSourceAddedAt
	delete person.noteSourceEntries

	Object.assign(person, noteEntriesField)
}

// A note or a source is one text now, the separate links of an older version are put at the end of that text, each as a source of its own, an address that is already in the text is not added twice, the links list of the person is removed, and the links of the relations, places and events become an empty list again because other code of the page expects the list to be there, this is done on every load and import so nothing that was saved is ever lost
function appendLegacyLinks(noteText, links) {
	let existingText = typeof noteText == `string` ? noteText : ``
	let missingLinks = sanitizeLinks({
		links : links
	}).filter((link) => !existingText.includes(link))

	return [existingText.trim(), ...missingLinks].filter((textPart) => textPart != ``).join(`\n---\n`)
}

// True from the moment any record had links that were moved, so the start and the import know that the migrated data has to be saved
let didMigrateLegacyLinks = false

function migrateLegacyLinksToSources(person) {
	if(Object.hasOwn(person, `links`) || Object.hasOwn(person, `link`)){
		person.note = appendLegacyLinks(person.note, Array.isArray(person.links) ? person.links : [person.link])
		didMigrateLegacyLinks = true
	}

	delete person.links
	delete person.link

	moveLegacyLinksInNode(person)

	delete person.links
}

// Everything that a person holds is walked, the names, the births, the deaths, the gender, the relations, the places and the life events, whatever list or object they are kept in, every record with links gets them at the end of its note, and its links list is an empty list again, because the code of the page expects the list to be there
function moveLegacyLinksInNode(node) {
	if(Array.isArray(node)){
		node.forEach(moveLegacyLinksInNode)

		return
	}

	if(!isPlainObject(node)){
		return
	}

	if(Array.isArray(node.links) || typeof node.link == `string`){
		let legacyLinks = Array.isArray(node.links) && node.links.length > 0 ? node.links : typeof node.link == `string` ? [node.link] : []
		let mergedNote = appendLegacyLinks(node.note, legacyLinks)

		if(legacyLinks.length > 0){
			didMigrateLegacyLinks = true
		}

		if(mergedNote != ``){
			node.note = mergedNote
		}

		node.links = []

		delete node.link
	}

	Object.values(node).forEach(moveLegacyLinksInNode)
}

// An import cleans every person first, a tag list or a palette of tints in an older backup is ignored
let originalApplyImport = applyImport

applyImport = (data) => {
	Object.values(data.persons).forEach(sanitizePersonExtras)

	originalApplyImport(data)

	moveLegacyLinksAfterLoad()
}

// The people of the browser are cleaned before the first drawing, before the saved copy is remembered, so cleaning never counts as a change
let originalStartApp = startApp

startApp = () => {
	didMigrateLegacyLinks = false

	// The tints that an older version kept in the browser are not used any more
	try {
		localStorage.removeItem(`tagPalette`)
	} catch {}

	Object.values(persons).forEach(sanitizePersonExtras)

	if(didMigrateLegacyLinks){
		saveData()
	}

	originalStartApp()

	moveLegacyLinksAfterLoad()
}

// The cleaning of the page can rebuild a relation, a place or an event, so the links are moved a second time when the page is ready, and when that finds any, the result is saved and the person on screen is drawn again
function moveLegacyLinksAfterLoad() {
	didMigrateLegacyLinks = false

	Object.values(persons).forEach(sanitizePersonExtras)

	if(didMigrateLegacyLinks){
		saveData()
		viewPerson()
	}
}

// The header island gets the note and the links to the right of the name, a note that is longer than four lines is cut with a Show more, the edit action is the way into the edit dialog
let originalViewPerson = viewPerson

viewPerson = (...viewArguments) => {
	originalViewPerson(...viewArguments)

	renderPersonAbout()
}

function buildPersonAboutLinkHtml(link) {
	return isWebAddress(link)
		? `<a class="sourceLink" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${escapeHtml(getLinkLabel(link))}</a>`
		: `<span>${escapeHtml(link)}</span>`
}

function renderPersonAbout() {
	let aboutElement = document.getElementById(`headerAbout`)
	let person = persons[activeHistory.at(-1)]

	if(!person || isDirectoryOpen()){
		aboutElement.innerHTML = ``

		return
	}

	let hasContent = Boolean(person.note)
	// The note is always shown whole, the island grows to fit it
	let noteHtml = person.note ? `<div class="note">${buildNoteHtml(person.note)}</div>` : ``

	aboutElement.classList.toggle(`blank`, !hasContent)

	aboutElement.innerHTML = `<div class="top"><span class="label">Notes</span><span class="aboutEdit" onclick="openPersonDetails()">${hasContent ? `edit` : `+ Note`}</span></div>${noteHtml}`
}

// The search box is read by the main search only, the relations dialogs ask for matches with their own words and keep the old behaviour, a word matches when it is in the name or in the note
let originalFindPersonMatches = findPersonMatches

function isMainSearchQuery(terms) {
	return splitSearchTerms(document.getElementById(`search`).value).join(` `) == terms.join(` `)
}

findPersonMatches = (terms) => {
	if(!isMainSearchQuery(terms)){
		return originalFindPersonMatches(terms)
	}

	let matches = []

	for(let [id, person] of Object.entries(persons)){
		let preferredName = getPreferredName(person)
		let noteText = getNotePlainText(person.note ?? ``).toLowerCase()
		let isTermMatching = (term, nameText) => nameText.includes(term) || noteText.includes(term)
		let matchedName = [preferredName, ...(person.names?.variants ?? [])].find((name) => {
			let nameText = formatNameSearchText(name).toLowerCase()

			return terms.every((term) => isTermMatching(term, nameText))
		})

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

// The edit dialog holds the note of the person on screen, it is opened by the edit action of the header, nothing is changed until Save is pressed
function openPersonDetails() {
	let personId = activeHistory.at(-1)
	let person = persons[personId]

	if(!person){
		return
	}

	personDetailsPersonId = personId

	document.getElementById(`personDetailsTitle`).textContent = `Edit ${getNameLabel(person)}`
	document.getElementById(`personNote`).value = person.note ?? ``

	updatePersonNoteAddedAt(person)
	updatePersonNoteSessionButton()

	document.getElementById(`personDetailsDialog`).showModal()
}

// The box of the note is plain text, the moments are never typed, the fine line under it only says when the newest dated line was added, each line shows its own moment on the profile
function updatePersonNoteAddedAt(person) {
	let newestAddedAt = (person.noteSourceEntries ?? [])
		.map((entry) => entry.addedAt)
		.filter(isValidSourceAddedAt)
		.sort()
		.at(-1)
	let element = document.getElementById(`personNoteAddedAt`)

	element.textContent = newestAddedAt ? `Newest line added ${formatSourceAddedAt(newestAddedAt)}` : ``
	element.hidden = !newestAddedAt
}

// The session source can go into the note as a new line of its own, it is off when there is none or when the note already has it as a line
function updatePersonNoteSessionButton() {
	let buttonElement = document.getElementById(`personNoteSessionSource`)

	if(!buttonElement){
		return
	}

	let isMissing = sessionSourceText == ``
	let isPresent = !isMissing && splitSourceEntryTexts(document.getElementById(`personNote`).value, true).some((line) => normalizeSourceKey(line) == normalizeSourceKey(sessionSourceText))

	buttonElement.disabled = isMissing || isPresent
	buttonElement.title = isMissing ? `Type a session source in the toolbar first` : isPresent ? `The session source is already a line of this note` : `Add the session source as a new line of this note`
}

// The session source goes at the end of the note on a line of its own, the lines that were there keep their moments, the new line gets the moment of the save
function addSessionSourceToPersonNote() {
	let noteElement = document.getElementById(`personNote`)

	if(sessionSourceText == ``){
		return
	}

	let noteText = noteElement.value.replace(/\s+$/, ``)

	noteElement.value = noteText == `` ? sessionSourceText : `${noteText}\n${sessionSourceText}`
	noteElement.dispatchEvent(new Event(`input`, {
		bubbles : true
	}))

	updatePersonNoteSessionButton()
}

document.getElementById(`personNote`).addEventListener(`input`, () => updatePersonNoteSessionButton())

function closePersonDetails() {
	document.getElementById(`personDetailsDialog`).close()
}

// Saves what is in the dialog on the person, the person is cleaned like everywhere else, which drops what is empty, and the profile is drawn again, which also saves
function savePersonDetails(event) {
	event.preventDefault()

	let person = persons[personDetailsPersonId]

	if(!person){
		closePersonDetails()

		return
	}

	// Each line of the note keeps the moment it was first saved with, only new lines get the moment of this save, a line that was removed takes its moment with it
	let previousEntries = reconcileSourceEntries(person.note ?? ``, person.noteSourceEntries, person.noteSourceAddedAt, true)
	let newNoteText = document.getElementById(`personNote`).value

	person.note = newNoteText

	writeSourceEntries(person, stampSourceEntries(previousEntries, newNoteText, new Map(), true), `noteSourceEntries`)

	sanitizePersonExtras(person)
	saveData()
	closePersonDetails()
	viewPerson(personDetailsPersonId)
}

// A person who is mentioned in a note or a source is saved as the token @[id|name], the id is what the link follows, so a rename never breaks it, and the name in the token is only the last known one, it is shown as plain text when the person has been deleted, the boxes in which a mention can be typed are made further down, this part holds the helpers that only read text

// The name as it is written in a note, the given name, the nickname in single quotes and the family name, the characters that the token uses are left out
function formatMentionName(person) {
	let name = getPreferredName(person)
	let nameText = [name.firstName, name.nickname ? `'${name.nickname}'` : null, name.lastName]
		.filter((namePart) => namePart)
		.join(` `)

	return (nameText || getNameLabel(person)).replace(/[\[\]|]/g, ``)
}

function escapeRegularExpression(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, `\\$&`)
}

// The note as readable text, which is what the search looks through
function getNotePlainText(noteText) {
	return noteText.replace(/\r?\n---\r?\n/g, `\n`).replace(/@\[(\d+)(?:\|([^\]]*))?\]/g, (token, personId, cachedLabel) => persons[Number(personId)] ? `@${formatMentionName(persons[Number(personId)])}` : `@${cachedLabel || ``}`)
}

// Web addresses in a note lose the punctuation that ends a sentence, and a closing bracket only when it has no opening bracket in the address
function trimNoteUrl(url) {
	let trimmedUrl = url

	while(trimmedUrl.length > 0){
		let lastCharacter = trimmedUrl.at(-1)
		let openingCharacter = {
			')' : `(`,
			']' : `[`,
			'}' : `{`
		}[lastCharacter]

		if(`.,;:!?'"`.includes(lastCharacter) || (openingCharacter && trimmedUrl.split(lastCharacter).length > trimmedUrl.split(openingCharacter).length)){
			trimmedUrl = trimmedUrl.slice(0, -1)
		} else {
			break
		}
	}

	return trimmedUrl
}

// The note of the header, every piece of text is escaped on its own, a mention is a link to the person with the name they have now, a mention of a deleted person is plain text, and a web address is drawn like every other link of the page
// How often every word is in a text, in lower case, so that two texts can be compared without caring about the order of their words
function countSourceWords(text) {
	let wordCounts = new Map()

	for(let word of `${text ?? ``}`.toLowerCase().split(/\s+/)){
		if(word != ``){
			wordCounts.set(word, (wordCounts.get(word) ?? 0) + 1)
		}
	}

	return wordCounts
}

function isValidSourceAddedAt(value) {
	return typeof value == `string` && value != `` && !Number.isNaN(Date.parse(value))
}

// Written in the time of the person looking at it, 6 Dec 2026, 4:34 PM
function formatSourceAddedAt(isoText) {
	let date = new Date(isoText)
	let monthNames = [`Jan`, `Feb`, `Mar`, `Apr`, `May`, `Jun`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec`]

	if(Number.isNaN(date.getTime())){
		return ``
	}

	let hour = date.getHours() % 12 == 0 ? 12 : date.getHours() % 12

	return `${date.getDate()} ${monthNames[date.getMonth()]} ${date.getFullYear()}, ${hour}:${`${date.getMinutes()}`.padStart(2, `0`)} ${date.getHours() < 12 ? `AM` : `PM`}`
}

// The small grey line under a source, nothing when the source has no recorded moment
function buildSourceAddedAtHtml(isoText) {
	let addedAtText = isValidSourceAddedAt(isoText) ? formatSourceAddedAt(isoText) : ``

	return addedAtText == `` ? `` : `<span class="sourceAddedAt">Added ${escapeHtml(addedAtText)}</span>`
}

// Every source entry of an item keeps its own moment, the text of the item stays in note exactly as before so everything that reads note keeps working, and beside it sourceEntries holds { text, addedAt } only for the entries that have a moment, an entry with no moment is simply not listed there, so an old source never gets a made up date, the general note of a person does the same in noteSourceEntries, where an entry is one line of the note instead of one source block
function splitSourceEntryTexts(noteText, isLines = false) {
	let text = `${noteText ?? ``}`

	if(isLines){
		return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line != ``)
	}

	return removeRepeatedSources(text.split(/\r?\n---\r?\n/)).map((sourceText) => sourceText.trim())
}

// The entries of an item as they are now, each text of the note gets the moment that a stored entry with the same text has, a stored entry is used once, an item saved by the previous version has one moment for the whole item, it goes on the entry that was the newest then, the first source block, or the last line of a general note, since a note is written downwards, and when nothing was stored the entries have no moment
function reconcileSourceEntries(noteText, storedEntries, legacyAddedAt, isLines = false) {
	let texts = splitSourceEntryTexts(noteText, isLines)
	let unusedEntries = Array.isArray(storedEntries) ? storedEntries.filter((entry) => typeof entry?.text == `string` && isValidSourceAddedAt(entry.addedAt)) : null
	let entries = texts.map((text) => {
		let matchIndex = unusedEntries === null ? -1 : unusedEntries.findIndex((entry) => normalizeSourceKey(entry.text) == normalizeSourceKey(text))

		if(matchIndex == -1){
			return {
				text : text
			}
		}

		let addedAt = unusedEntries[matchIndex].addedAt

		unusedEntries.splice(matchIndex, 1)

		return {
			text : text,
			addedAt : addedAt
		}
	})

	if(unusedEntries === null && isValidSourceAddedAt(legacyAddedAt) && entries.length > 0){
		entries[isLines ? entries.length - 1 : 0].addedAt = legacyAddedAt
	}

	return entries
}

// The property to spread onto a cleaned record, only the entries with a moment, nothing when none has one
function buildSourceEntriesField(noteText, storedEntries, legacyAddedAt, isLines = false, fieldName = `sourceEntries`) {
	let stampedEntries = reconcileSourceEntries(noteText, storedEntries, legacyAddedAt, isLines).filter((entry) => entry.addedAt)

	return stampedEntries.length == 0 ? {} : {
		[fieldName] : stampedEntries
	}
}

// Writes the entries onto a record and takes away the single moment of the previous version
function writeSourceEntries(record, entries, fieldName = `sourceEntries`) {
	let stampedEntries = entries.filter((entry) => isValidSourceAddedAt(entry.addedAt))

	delete record[fieldName == `sourceEntries` ? `sourceAddedAt` : `noteSourceAddedAt`]

	if(stampedEntries.length == 0){
		delete record[fieldName]
	} else {
		record[fieldName] = stampedEntries
	}
}

// How much two texts are the same text, the share of the words of the longer one that the shorter one also has, used to see that a line of a general note was edited in place
function getSourceSimilarity(firstText, secondText) {
	let firstCounts = countSourceWords(firstText)
	let secondCounts = countSourceWords(secondText)
	let sharedCount = 0
	let firstTotal = 0
	let secondTotal = 0

	for(let [word, count] of firstCounts){
		firstTotal += count
		sharedCount += Math.min(count, secondCounts.get(word) ?? 0)
	}

	for(let count of secondCounts.values()){
		secondTotal += count
	}

	return Math.max(firstTotal, secondTotal) == 0 ? 0 : sharedCount / Math.max(firstTotal, secondTotal)
}

// The entries to save, an entry that was already there keeps its moment, or keeps having none, an entry that was edited in its row keeps the moment of the row it came from (renames maps the new text to the text it had), a line of a general note that was changed in place keeps its moment when most of its words are still there, and only what is really new gets the moment of this save, an entry that was taken away takes its moment with it
function stampSourceEntries(previousEntries, noteText, renames = new Map(), isLines = false) {
	let nowText = new Date().toISOString()
	let unusedPrevious = [...(previousEntries ?? [])]
	let results = splitSourceEntryTexts(noteText, isLines).map((text) => ({
		text : text,
		previous : null
	}))

	let takePrevious = (result, index) => {
		result.previous = unusedPrevious[index]

		unusedPrevious.splice(index, 1)
	}

	for(let result of results){
		let index = unusedPrevious.findIndex((entry) => normalizeSourceKey(entry.text) == normalizeSourceKey(result.text))

		if(index != -1){
			takePrevious(result, index)
		}
	}

	for(let result of results.filter((candidate) => candidate.previous === null)){
		let oldKey = renames.get(normalizeSourceKey(result.text))
		let index = oldKey === undefined ? -1 : unusedPrevious.findIndex((entry) => normalizeSourceKey(entry.text) == oldKey)

		if(index != -1){
			takePrevious(result, index)
		}
	}

	if(isLines){
		for(let result of results.filter((candidate) => candidate.previous === null)){
			let bestIndex = -1
			let bestScore = .5

			unusedPrevious.forEach((entry, index) => {
				let score = getSourceSimilarity(entry.text, result.text)

				if(score >= bestScore){
					bestIndex = index
					bestScore = score
				}
			})

			if(bestIndex != -1){
				takePrevious(result, bestIndex)
			}
		}
	}

	return results.map((result) => {
		if(result.previous === null){
			return {
				text : result.text,
				addedAt : nowText
			}
		}

		return isValidSourceAddedAt(result.previous.addedAt) ? {
			text : result.text,
			addedAt : result.previous.addedAt
		} : {
			text : result.text
		}
	})
}

// The moment of one entry, looked up by its text among the entries with a moment
function findSourceEntryAddedAt(entries, text) {
	return (entries ?? []).find((entry) => normalizeSourceKey(entry.text) == normalizeSourceKey(text))?.addedAt ?? null
}

// The dialogs of names, dates and genders work on copies of the variants, each copy remembers the entries it had when the dialog opened in baselineEntries, so saving can tell what is new, the copies are rebuilt from the boxes on every keystroke, so the rebuilt copy takes these along
function prepareDraftSourceBaselines(variants) {
	for(let variant of variants){
		variant.baselineEntries = reconcileSourceEntries(variant.note ?? ``, variant.sourceEntries, variant.sourceAddedAt)
	}

	return variants
}

function getDraftSourceCarry(variant) {
	return Array.isArray(variant?.baselineEntries) ? {
		baselineEntries : variant.baselineEntries
	} : {}
}

// On save every kept variant gets its entries stamped against what it had when the dialog opened, an entry that was there keeps its moment, an entry edited in its row keeps the moment of the row, only a new entry gets the moment of this save, and the copy of the start is taken off
function finishDraftSourceStamps(variants, primaryElement) {
	let renames = getSourceRenames(primaryElement)

	for(let variant of variants){
		writeSourceEntries(variant, stampSourceEntries(variant.baselineEntries ?? [], variant.note ?? ``, renames))

		delete variant.baselineEntries
	}
}

// The sources of an item, each entry followed straight under it by its own grey moment when it has one, with no entries given it is drawn exactly as before
function buildNoteHtml(noteText, entries = null) {
	let sourceTexts = noteText.split(/\r?\n---\r?\n/)

	if(sourceTexts.length == 1){
		return `${buildSingleNoteHtml(noteText)}${buildSourceAddedAtHtml(findSourceEntryAddedAt(entries, noteText))}`
	}

	return sourceTexts
		.filter((sourceText) => sourceText.trim() != ``)
		.map((sourceText) => `<span class="sourceItem">${buildSingleNoteHtml(sourceText)}${buildSourceAddedAtHtml(findSourceEntryAddedAt(entries, sourceText))}</span>`)
		.join(``)
}

// One source, or a whole note, as html
function buildSingleNoteHtml(noteText) {
	let html = ``
	let position = 0

	for(let match of noteText.matchAll(/@\[(\d+)(?:\|([^\]]*))?\]|https?:\/\/[^\s<>"']+/gi)){
		html += escapeHtml(noteText.slice(position, match.index))
		position = match.index + match[0].length

		if(match[1] !== undefined){
			let person = persons[Number(match[1])]

			html += person ? `<span class="mention" data-person-id="${Number(match[1])}" onclick="event.stopPropagation(); viewPerson(this.dataset.personId)">${escapeHtml(formatMentionName(person))}${buildBirthNameCueHtml(person)}</span>` : escapeHtml(`@${match[2] || `Unknown person`}`)
		} else {
			let url = trimNoteUrl(match[0])

			position = match.index + url.length
			html += url == `` ? `` : buildPersonAboutLinkHtml(url)
		}
	}

	return `${html}${escapeHtml(noteText.slice(position))}`
}

// The people whose given name, nickname, family name or birth name hold every word typed, a year of birth and of death tells people with the same name apart
function findMentionMatches(queryText) {
	let terms = splitSearchTerms(queryText)

	return Object.entries(persons)
		.filter(([personId, person]) => [getPreferredName(person), ...(person.names?.variants ?? [])].some((name) => {
			let nameText = formatNameSearchText(name).toLowerCase()

			return terms.every((term) => nameText.includes(term))
		}))
		.map(([personId, person]) => ({
			personId : Number(personId),
			label : formatMentionName(person),
			birthNameCueHtml : buildPersonCueHtml(person),
			cueText : ``
		}))
		.sort((firstMatch, secondMatch) => firstMatch.label.localeCompare(secondMatch.label))
		.slice(0, 6)
}

// One text box for a note or a source, with the @mention list and the quick create of a person, it is made once for the note of a person and for the source of a relation, a place and a life event, this part comes after the note helpers above, which read and show the text, the text of a box is kept the way it is saved, with a mention as the token @[id|name], but it is shown as @Name while it is typed, this is done by giving the box its own value property, so the code of every dialog keeps reading and writing box.value as before and never sees a token on screen, nor a name in the data

let sourceEditors = new WeakMap()
let textareaValueDescriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, `value`)

// The box that a person is being created for, null when none is
let activeSourceEditor = null

// What is really in the box, the names that the person sees
function getDraftSourceText(editor) {
	return textareaValueDescriptor.get.call(editor.textareaElement)
}

// Remembers a mention of the box and answers the text that stands for it, when another person already has the same text a number is added so every text stands for one person only
function registerSourceMention(editor, personId) {
	let numericId = Number(personId)
	let label = formatMentionName(persons[numericId])
	let text = `@${label}`

	if(editor.mentions.some((mention) => mention.text == text && mention.personId != numericId)){
		text = `@${label} (#${numericId})`
	}

	if(!editor.mentions.some((mention) => mention.text == text)){
		editor.mentions.push({
			personId : numericId,
			text : text
		})
	}

	return text
}

// Tokens become names, a token of a person who was deleted becomes plain text with the last known name
function convertSourceToDraft(editor, storedText) {
	editor.mentions = []

	return storedText.replace(/@\[(\d+)(?:\|([^\]]*))?\]/g, (token, personId, cachedLabel) => persons[Number(personId)] ? registerSourceMention(editor, personId) : `@${cachedLabel || `Unknown person`}`)
}

// Names that were chosen from the list become tokens again, the longest text goes first so a short name never takes a piece of a longer one, and a name only counts when no letter or digit follows it
function convertDraftToSource(editor, draftText) {
	let storedText = draftText.replace(/\r\n/g, `\n`)

	for(let mention of [...editor.mentions].sort((firstMention, secondMention) => secondMention.text.length - firstMention.text.length)){
		let person = persons[mention.personId]

		if(!person){
			continue
		}

		storedText = storedText.replace(new RegExp(`${escapeRegularExpression(mention.text)}(?![\\p{L}\\p{N}])`, `gu`), () => `@[${mention.personId}|${formatMentionName(person)}]`)
	}

	return storedText
}

// An @ that starts the text or follows a space or punctuation, with the text up to the cursor after it, opens the list, an @ that is part of a mention that is already in the box does not
function findSourceMentionTrigger(editor) {
	let draftText = getDraftSourceText(editor)
	let caretIndex = editor.textareaElement.selectionStart
	let match = /(^|[\s(\[{"'.,;:!?\-])@([^\n@\[\]]{0,40})$/.exec(draftText.slice(0, caretIndex))

	if(!match){
		return null
	}

	let startIndex = match.index + match[1].length

	if(editor.mentions.some((mention) => draftText.startsWith(mention.text, startIndex) && caretIndex >= startIndex + mention.text.length)){
		return null
	}

	return {
		startIndex : startIndex,
		endIndex : caretIndex,
		queryText : match[2]
	}
}

function hideSourceMentionSuggestions(editor) {
	editor.suggestionsElement.innerHTML = ``
	editor.suggestionsElement.hidden = true
	editor.range = null
}

// Draws the list again from the text before the cursor, the last row creates a new person from what was typed, and the list closes when there is no @ to follow or it was dismissed with Escape
function updateSourceMentionSuggestions(editor) {
	let range = findSourceMentionTrigger(editor)

	if(!range || range.startIndex === editor.dismissedStart){
		if(!range){
			editor.dismissedStart = null
		}

		hideSourceMentionSuggestions(editor)

		return
	}

	editor.range = range
	editor.matches = findMentionMatches(range.queryText)
	editor.index = Math.min(editor.index, editor.matches.length)

	let rowsHtml = editor.matches
		.map((match, index) => `<div class="mentionRow${index == editor.index ? ` selected` : ``}" data-row-index="${index}"><span class="mentionName">${escapeHtml(match.label)}${match.birthNameCueHtml}</span><span class="cue">${escapeHtml(match.cueText)}</span></div>`)
		.join(``)
	let typedText = range.queryText.trim()

	editor.suggestionsElement.innerHTML = `${rowsHtml}<div class="mentionRow create${editor.index == editor.matches.length ? ` selected` : ``}" data-row-index="${editor.matches.length}"><span class="mentionName">+ Create new person${typedText == `` ? `` : ` \u201c${escapeHtml(typedText)}\u201d`}\u2026</span></div>`
	editor.suggestionsElement.hidden = false
}

// Puts @Name in the place of the typed @text and a space after it, with the cursor behind it, the input event is sent so the dialog that holds the box notices the change
function insertSourceMention(editor, personId, range) {
	let draftText = getDraftSourceText(editor)
	let insertedText = `${registerSourceMention(editor, personId)} `
	let textBefore = draftText.slice(0, range.startIndex)
	let caretIndex = textBefore.length + insertedText.length

	textareaValueDescriptor.set.call(editor.textareaElement, `${textBefore}${insertedText}${draftText.slice(range.endIndex)}`)

	hideSourceMentionSuggestions(editor)

	editor.textareaElement.focus()
	editor.textareaElement.setSelectionRange(caretIndex, caretIndex)
	editor.textareaElement.dispatchEvent(new Event(`input`, {
		bubbles : true
	}))
}

function chooseSourceMention(editor, index) {
	if(index >= editor.matches.length){
		startSourceMentionCreate(editor)

		return
	}

	insertSourceMention(editor, editor.matches[index].personId, editor.range)
}

// The new person dialog opens on top of the dialog of the box with what was typed after the @ split on the last space into a given and a family name, the dialog below keeps everything that was typed in it
function startSourceMentionCreate(editor) {
	let typedText = editor.range.queryText.trim()
	let lastSpaceIndex = typedText.lastIndexOf(` `)

	editor.createRange = {
		...editor.range
	}
	activeSourceEditor = editor

	hideSourceMentionSuggestions(editor)
	addPerson()

	if(typedText != ``){
		document.getElementById(`newPersonFirst`).value = lastSpaceIndex == -1 ? typedText : typedText.slice(0, lastSpaceIndex)
		document.getElementById(`newPersonLast`).value = lastSpaceIndex == -1 ? `` : typedText.slice(lastSpaceIndex + 1)

		updatePersonCreateForm(`newPerson`)
	}
}

// While the list is open the arrows move through it, Enter and Tab choose the row, and Escape closes the list only, not the dialog
function handleSourceKey(editor, event) {
	if(editor.range === null){
		return
	}

	if(event.key == `ArrowDown` || event.key == `ArrowUp`){
		event.preventDefault()

		editor.index = (editor.index + (event.key == `ArrowDown` ? 1 : -1) + editor.matches.length + 1) % (editor.matches.length + 1)

		updateSourceMentionSuggestions(editor)
	} else if(event.key == `Enter` || event.key == `Tab`){
		event.preventDefault()

		chooseSourceMention(editor, editor.index)
	} else if(event.key == `Escape`){
		event.preventDefault()
		event.stopPropagation()

		editor.dismissedStart = editor.range.startIndex

		hideSourceMentionSuggestions(editor)
	}
}

// Makes a text box a source box, the list is drawn in suggestionsElement, which is the box that is given, or a new one right under the text box
function attachSourceMentions(textareaElement, suggestionsElement = null) {
	if(!textareaElement || textareaElement.tagName != `TEXTAREA` || sourceEditors.has(textareaElement)){
		return
	}

	let listElement = suggestionsElement

	if(!listElement){
		listElement = document.createElement(`div`)
		listElement.className = `mentionSuggestions inline`
		listElement.hidden = true

		textareaElement.insertAdjacentElement(`afterend`, listElement)
	}

	let editor = {
		textareaElement : textareaElement,
		suggestionsElement : listElement,
		mentions : [],
		matches : [],
		index : 0,
		range : null,
		createRange : null,
		dismissedStart : null
	}

	sourceEditors.set(textareaElement, editor)

	Object.defineProperty(textareaElement, `value`, {
		configurable : true,
		get : () => convertDraftToSource(editor, getDraftSourceText(editor)),
		set : (storedText) => textareaValueDescriptor.set.call(textareaElement, convertSourceToDraft(editor, `${storedText ?? ``}`))
	})

	// The mouse is kept from taking the focus when it presses on the list, so a click on a row still reaches the row
	listElement.addEventListener(`mousedown`, (event) => event.preventDefault())
	listElement.addEventListener(`click`, (event) => {
		let rowElement = event.target.closest(`.mentionRow`)

		if(rowElement){
			chooseSourceMention(editor, Number(rowElement.dataset.rowIndex))
		}
	})

	textareaElement.addEventListener(`input`, () => {
		editor.index = 0

		updateSourceMentionSuggestions(editor)
	})
	textareaElement.addEventListener(`keydown`, (event) => handleSourceKey(editor, event))
	textareaElement.addEventListener(`keyup`, (event) => {
		if([`ArrowLeft`, `ArrowRight`, `Home`, `End`].includes(event.key)){
			editor.index = 0

			updateSourceMentionSuggestions(editor)
		}
	})
	textareaElement.addEventListener(`click`, () => updateSourceMentionSuggestions(editor))
	textareaElement.addEventListener(`blur`, () => hideSourceMentionSuggestions(editor))
}

// Saving a person that was started from a source box makes the person like the normal dialog does, but stays on the dialog of the box and puts the mention in the text instead of opening the new person
let originalSaveNewPerson = saveNewPerson

saveNewPerson = (event) => {
	if(activeSourceEditor === null){
		originalSaveNewPerson(event)

		return
	}

	event.preventDefault()

	newPersonDraft = readPersonCreateState(`newPerson`)

	let issue = getPersonCreateIssue(newPersonDraft)

	if(issue != ``){
		showPersonCreateIssue(`newPerson`, issue)

		return
	}

	let newId = createPersonRecord(newPersonDraft)
	let editor = activeSourceEditor

	saveData()

	activeSourceEditor = null

	closeNewPerson()
	insertSourceMention(editor, newId, editor.createRange)
}

// Cancelling or closing the new person dialog gives the cursor back to the box
document.getElementById(`newPersonDialog`).addEventListener(`close`, () => {
	if(activeSourceEditor !== null){
		let editor = activeSourceEditor

		activeSourceEditor = null

		editor.textareaElement.focus()
	}
})

// A source field is the text box that is in the page, always kept empty at the top of the island of the sources, with the sources that were entered under it as compact rows, a source is entered with Enter or when the box is left, and a row gets its own box again while it is being edited, only until the box is left, nothing about that is saved
let sourceSeparator = `\n---\n`

function getSourceSegment(editor) {
	return convertDraftToSource(editor, getDraftSourceText(editor))
}

// Two sources are the same source when they are the same text apart from the case, the spaces and a slash at the end, so the same link is never listed twice
function normalizeSourceKey(sourceText) {
	return sourceText.trim().toLowerCase().replace(/\s+/g, ` `).replace(/\/+$/, ``)
}

function removeRepeatedSources(sources) {
	return sources.filter((source, index) => source.trim() != `` && sources.findIndex((otherSource) => normalizeSourceKey(otherSource) == normalizeSourceKey(source)) == index)
}

// The text of a row, a mention is the name of the person without a link, so a click in the dialog never leaves it, and a web address inside the text is a link
function buildSourceEntryTextHtml(storedText) {
	let html = ``
	let position = 0

	for(let match of storedText.matchAll(/@\[(\d+)(?:\|([^\]]*))?\]|https?:\/\/[^\s<>"']+/gi)){
		html += escapeHtml(storedText.slice(position, match.index))
		position = match.index + match[0].length

		if(match[1] !== undefined){
			html += `<span class="mention">@${escapeHtml(persons[Number(match[1])] ? formatMentionName(persons[Number(match[1])]) : match[2] || `Unknown person`)}</span>`
		} else {
			let url = trimNoteUrl(match[0])

			position = match.index + url.length
			html += url == `` ? `` : buildPersonAboutLinkHtml(url)
		}
	}

	return `${html}${escapeHtml(storedText.slice(position))}`
}

// A row of one web address is its address without the https:// as a link, and the whole address in small grey letters under it, any other source is its text, with the mentions as names
function buildSourceEntryHtml(sourceText, index, addedAtHtml = ``) {
	let trimmedText = sourceText.trim()
	let isAddress = isWebAddress(trimmedText) && !/\s/.test(trimmedText)
	let bodyHtml = isAddress
		? `<a class="title" href="${escapeHtml(trimmedText)}" target="_blank" rel="noopener noreferrer">${escapeHtml(trimmedText.replace(/^https?:\/\/(?:www\.)?/i, ``).replace(/\/+$/, ``))}</a><div class="full" title="${escapeHtml(trimmedText)}">${escapeHtml(trimmedText)}</div>`
		: `<div class="title text">${buildSourceEntryTextHtml(trimmedText)}</div>`

	return `<div class="sourceEntry" data-index="${index}"><div class="body">${bodyHtml}${addedAtHtml}</div><button type="button" class="edit" title="Edit this source">Edit</button></div>`
}

// The moment of a row, found by its text, a row that was edited in this dialog is found by the text it had before, a row that was entered in this dialog has none until it is saved
function getSourceRowAddedAt(list, sourceText) {
	let key = normalizeSourceKey(sourceText)

	return list.stamps.get(key) ?? list.stamps.get(list.renames.get(key)) ?? null
}

function renderSourceEntries(list) {
	// Every row has its own moment straight under it, rows with none show nothing
	list.entriesElement.innerHTML = list.sources.map((sourceText, index) => buildSourceEntryHtml(sourceText, index, buildSourceAddedAtHtml(getSourceRowAddedAt(list, sourceText)))).join(``)
	list.entriesElement.classList.toggle(`locked`, list.primaryElement.disabled)

	updateSessionSourceButton(list)
}

// Every source field that is in the page, so the buttons for the session source can all follow it when it changes
let sourceLists = []

// The button beside the empty box is on while there is a session source that is not yet in the sources of what is being edited, the sources of a source that the page worked out cannot be changed
function updateSessionSourceButton(list) {
	let isMissing = sessionSourceText == ``
	let isPresent = !isMissing && list.sources.some((source) => normalizeSourceKey(source) == normalizeSourceKey(sessionSourceText))

	list.sessionSourceButton.disabled = isMissing || isPresent || list.primaryElement.disabled
	list.sessionSourceButton.title = isMissing ? `Type a session source in the toolbar first` : isPresent ? `The session source is already one of these sources` : `Add the session source to these sources`
}

function refreshSessionSourceButtons() {
	for(let list of sourceLists){
		updateSessionSourceButton(list)
	}

	updatePersonNoteSessionButton()
}

// The session source becomes the newest source of the field, a source that is already there is not added again, anything typed in the box goes in first
function addSessionSource(list) {
	commitSourceDraft(list)

	if(sessionSourceText == `` || list.primaryElement.disabled){
		return
	}

	list.sources = removeRepeatedSources([sessionSourceText, ...list.sources])

	renderSourceEntries(list)
	notifySourceChange(list)
	notifySourceAdded(list)
}

// Tells the dialog that the sources changed, the dialog reads them from the box that is in the page
function notifySourceChange(list) {
	list.primaryElement.dispatchEvent(new Event(`input`, {
		bubbles : true
	}))
}

// Tells the page that a source was added to the box, an edited or removed row is not an added source, and typing in the box is not either because the text only becomes a source when it is entered, the Relations dialog uses this to confirm what the page worked out
function notifySourceAdded(list) {
	list.primaryElement.dispatchEvent(new Event(`sourceadded`, {
		bubbles : true
	}))
}

// What was typed in the box that is in the page becomes the newest row, a source that is already in the list is not added a second time, and the box is empty again
function commitSourceDraft(list) {
	let editor = list.editors[0]
	let draftText = getSourceSegment(editor).trim()

	if(draftText == ``){
		return
	}

	list.sources = removeRepeatedSources([draftText, ...list.sources])

	textareaValueDescriptor.set.call(list.primaryElement, ``)

	editor.mentions = []

	renderSourceEntries(list)
	notifySourceChange(list)
	notifySourceAdded(list)
}

// A row becomes a box with its source in it until the box is left, Enter and leaving the box keep the change, an empty box takes the source away, and Escape leaves the row as it was
function startSourceEntryEdit(list, index) {
	let entryElement = list.entriesElement.querySelector(`.sourceEntry[data-index="${index}"]`)

	if(!entryElement || list.primaryElement.disabled){
		return
	}

	let boxElement = document.createElement(`textarea`)

	boxElement.rows = 2
	boxElement.autocomplete = `off`

	entryElement.replaceChildren(boxElement)
	attachSourceMentions(boxElement)

	let editor = sourceEditors.get(boxElement)
	let isFinished = false

	textareaValueDescriptor.set.call(boxElement, convertSourceToDraft(editor, list.sources[index]))

	let finishEdit = (isKept) => {
		if(isFinished){
			return
		}

		isFinished = true

		let editedText = getSourceSegment(editor).trim()

		if(isKept){
			let oldKey = normalizeSourceKey(list.sources[index])
			let newKey = normalizeSourceKey(editedText)

			// The edited row is still the same source, so it keeps the moment of the text it had when the dialog opened, saving reads this to keep it
			if(editedText != `` && newKey != oldKey){
				list.renames.set(newKey, list.renames.get(oldKey) ?? oldKey)
			}

			list.sources = removeRepeatedSources(list.sources.flatMap((source, sourceIndex) => sourceIndex == index ? [editedText] : [source]))
		}

		renderSourceEntries(list)
		notifySourceChange(list)
	}

	boxElement.addEventListener(`keydown`, (event) => {
		if(event.defaultPrevented){
			return
		}

		if(event.key == `Enter` && !event.shiftKey){
			event.preventDefault()
			finishEdit(true)
		} else if(event.key == `Escape`){
			event.preventDefault()
			event.stopPropagation()
			finishEdit(false)
		}
	})
	boxElement.addEventListener(`blur`, () => finishEdit(true))

	boxElement.focus()
	boxElement.setSelectionRange(boxElement.value.length, boxElement.value.length)
}

// Fills the field from a saved text, one row for each source, the newest first, and the box is emptied
function setSourceList(list, storedText) {
	list.sources = removeRepeatedSources(storedText.split(/\r?\n---\r?\n/))

	// A new text has no moments until the dialog says which ones it has, so one record's moments are never shown under another record's sources
	list.stamps = new Map()

	textareaValueDescriptor.set.call(list.primaryElement, ``)

	list.editors[0].mentions = []

	renderSourceEntries(list)
}

function findSourceList(primaryElement) {
	return sourceLists.find((candidateList) => candidateList.primaryElement === primaryElement) ?? null
}

// The dialog tells the field the moments of the sources it just filled in, each is shown in grey under its own row, a row with none shows nothing
function setSourceListEntries(primaryElement, entries) {
	let list = findSourceList(primaryElement)

	if(!list){
		return
	}

	list.stamps = new Map((entries ?? [])
		.filter((entry) => isValidSourceAddedAt(entry.addedAt))
		.map((entry) => [normalizeSourceKey(entry.text), entry.addedAt]))

	renderSourceEntries(list)
}

// The rows edited while the dialog is open, from the new text to the text the row had at the start, so saving can keep the moment of an edited row
function getSourceRenames(primaryElement) {
	return findSourceList(primaryElement)?.renames ?? new Map()
}

function attachSourceList(primaryElement) {
	if(!primaryElement || primaryElement.tagName != `TEXTAREA`){
		return
	}

	attachSourceMentions(primaryElement)

	let entriesElement = document.createElement(`div`)
	let inputRowElement = document.createElement(`div`)
	let sessionSourceButton = document.createElement(`button`)

	entriesElement.className = `sourceEntries`
	inputRowElement.className = `sourceInput`
	sessionSourceButton.type = `button`
	sessionSourceButton.className = `sessionSourceButton`
	sessionSourceButton.textContent = `Use session source`

	primaryElement.parentElement.append(entriesElement)
	primaryElement.before(inputRowElement)
	inputRowElement.append(primaryElement, sessionSourceButton)

	let list = {
		primaryElement : primaryElement,
		editors : [sourceEditors.get(primaryElement)],
		entriesElement : entriesElement,
		renames : new Map(),
		stamps : new Map(),
		sessionSourceButton : sessionSourceButton,
		sources : []
	}

	sourceLists.push(list)

	sessionSourceButton.addEventListener(`click`, () => addSessionSource(list))

	// What was edited is only remembered while the dialog is open
	primaryElement.closest(`dialog`)?.addEventListener(`close`, () => {
		list.renames = new Map()
	})

	// The text that is typed in the box counts as the newest source even before it is entered, so saving never loses it
	Object.defineProperty(primaryElement, `value`, {
		configurable : true,
		get : () => removeRepeatedSources([getSourceSegment(list.editors[0]).trim(), ...list.sources]).join(sourceSeparator),
		set : (storedText) => setSourceList(list, `${storedText ?? ``}`)
	})

	primaryElement.addEventListener(`keydown`, (event) => {
		if(event.key == `Enter` && !event.shiftKey && !event.defaultPrevented){
			event.preventDefault()
			commitSourceDraft(list)
		}
	})
	primaryElement.addEventListener(`blur`, () => commitSourceDraft(list))

	entriesElement.addEventListener(`click`, (event) => {
		let editButton = event.target.closest(`button.edit`)

		if(editButton){
			startSourceEntryEdit(list, Number(editButton.closest(`.sourceEntry`).dataset.index))
		}
	})

	// The dialog turns the box off for a source that the page worked out, so the rows cannot be edited then
	new MutationObserver(() => renderSourceEntries(list)).observe(primaryElement, {
		attributes : true,
		attributeFilter : [`disabled`]
	})
}

// The note of a person is one text, the sources of everything else are a box with rows under it
attachSourceMentions(document.getElementById(`personNote`), document.getElementById(`personMentionSuggestions`))
attachSourceList(document.getElementById(`nameNote`))
attachSourceList(document.getElementById(`dateNote`))
attachSourceList(document.getElementById(`genderNote`))
attachSourceList(document.getElementById(`relationsNote`))
attachSourceList(document.getElementById(`lifeEventNote`))
attachSourceList(document.getElementById(`photoNote`))

// No dialog shows link boxes any more, but the code of the dialogs still asks for them, the containers in the page are never shown and always empty, and a container that is not in the page is drawn as nothing and read as an empty list
let originalReadDynamicLinks = readDynamicLinks
let originalRenderDynamicLinks = renderDynamicLinks

readDynamicLinks = (containerId) => document.getElementById(containerId) ? originalReadDynamicLinks(containerId) : []

renderDynamicLinks = (containerId, links, onChange) => {
	if(document.getElementById(containerId)){
		originalRenderDynamicLinks(containerId, links, onChange)
	}
}

// Every source of a person once, whichever record it is on, the names, the birth, the death, the gender, the relations, the places and the life events, a source that is on several records is listed once with every record that holds it, the key is the normalized text, so the same link in different case or with a slash at the end is the same source, and a note that the page worked out itself is not a source
function addPersonSources(sourceMap, noteText, contextText, stampedEntries = []) {
	if(typeof noteText != `string`){
		return
	}

	for(let sourceText of noteText.split(/\r?\n---\r?\n/)){
		let sourceKey = normalizeSourceKey(sourceText)

		if(sourceKey == ``){
			continue
		}

		if(!sourceMap.has(sourceKey)){
			sourceMap.set(sourceKey, {
				text : sourceText.trim(),
				contexts : new Set(),
				latestAddedAt : null
			})
		}

		let source = sourceMap.get(sourceKey)
		let addedAt = findSourceEntryAddedAt(stampedEntries, sourceText)

		source.contexts.add(contextText)

		// The most recent time this source was used anywhere on the person, ISO texts sort in time order
		if(isValidSourceAddedAt(addedAt) && (source.latestAddedAt === null || addedAt > source.latestAddedAt)){
			source.latestAddedAt = addedAt
		}
	}
}

function collectNodeSources(sourceMap, node, contextText) {
	if(Array.isArray(node)){
		node.forEach((item) => collectNodeSources(sourceMap, item, contextText))

		return
	}

	if(!isPlainObject(node)){
		return
	}

	if(!node.isAutoInferred && !`${node.note}`.includes(`computationally inferred`)){
		addPersonSources(sourceMap, node.note, contextText, node.sourceEntries)
	}

	for(let [key, value] of Object.entries(node)){
		if(key != `note`){
			collectNodeSources(sourceMap, value, contextText)
		}
	}
}

function collectPersonSources(person) {
	let sourceMap = new Map()

	collectNodeSources(sourceMap, person.names, `Name`)
	collectNodeSources(sourceMap, person.birth, `Birth`)
	collectNodeSources(sourceMap, person.death, `Death`)
	collectNodeSources(sourceMap, person.gender, `Gender`)

	for(let [role, entries] of Object.entries(person.relations ?? {})){
		for(let entry of Array.isArray(entries) ? entries : []){
			collectNodeSources(sourceMap, entry, `${relationRoleLabels[role] ?? role} \u00b7 ${getRelationEntryLabel(entry)}`)
		}
	}

	for(let photo of person.photos ?? []){
		collectNodeSources(sourceMap, photo, `Photo${photo.year == null ? `` : ` \u00b7 ${[photo.day, photo.month, photo.year].filter((part) => part != null).join(`/`)}`}`)
	}

	for(let customEvent of person.customEvents ?? []){
		collectNodeSources(sourceMap, customEvent, `Event \u00b7 ${customEvent.title ?? ``}${customEvent.place ? ` \u00b7 ${customEvent.place}` : ``}`)
	}

	return [...sourceMap.values()]
}

// The island under the two columns of the profile, each source drawn like every other source, with the records that hold it in small muted text under it, the island is empty and hidden when the person has no source
function renderSourcesIsland() {
	let islandElement = document.getElementById(`sourcesIsland`)
	let person = persons[activeHistory.at(-1)]

	if(!person || isDirectoryOpen()){
		islandElement.innerHTML = ``

		return
	}

	let sources = collectPersonSources(person)

	islandElement.innerHTML = sources.length == 0 ? `` : `<div class="heading"><span>Sources</span><span class="count">${sources.length}</span></div>${sources.map((source) => `<div class="sourceRow"><div class="sourceText">${buildNoteHtml(source.text)}</div><div class="sourceUsed">${[...source.contexts].map((contextText) => escapeHtml(contextText)).join(` \u00b7 `)}</div>${buildSourceLatestHtml(source.latestAddedAt)}</div>`).join(``)}`
}

// The grey line under a source of the island, the most recent time it was added to anything of the person, nothing when it was never dated
function buildSourceLatestHtml(isoText) {
	return isValidSourceAddedAt(isoText) ? `<span class="sourceAddedAt">Last used ${escapeHtml(formatSourceAddedAt(isoText))}</span>` : ``
}

let previousViewPerson = viewPerson

viewPerson = (...viewArguments) => {
	previousViewPerson(...viewArguments)

	renderSourcesIsland()
}

// The printable dossier of the person on screen, this part comes after the note helpers above, which the dossier uses, nothing in it runs until a key or a button asks for it, the dossier is built into #printDossier, which is hidden on screen and is the only thing that is shown on paper, it is filled when the options dialog is confirmed and when the browser is about to print on its own, and it is emptied again when the printing is over, so the page never carries a second copy of the profile

// The web addresses of the dossier in the order they are first met, each one once, the number of an address is its place in this list, it is made again for every dossier
let printSourceNumbers = new Map()

// The web address of a note is found in the same way as in the note of the header, the token of a mention is read with it
let printNotePattern = /@\[(\d+)(?:\|([^\]]*))?\]|https?:\/\/[^\s<>"']+/gi

function registerPrintSource(link) {
	if(!printSourceNumbers.has(link)){
		printSourceNumbers.set(link, printSourceNumbers.size + 1)
	}

	return printSourceNumbers.get(link)
}

// A note for paper, a mention is the name of the person as it is now, or the last known name when the person was deleted, a web address is the host name with its number when the appendix is on, and the whole address when it is off, everything else is escaped text with its line breaks kept by the stylesheet
function buildPrintNoteHtml(noteText, options) {
	let sourceTexts = noteText.split(/\r?\n---\r?\n/)

	if(sourceTexts.length == 1){
		return buildPrintSingleNoteHtml(noteText, options)
	}

	return sourceTexts
		.filter((sourceText) => sourceText.trim() != ``)
		.map((sourceText) => `<div class="sourceItem">${buildPrintSingleNoteHtml(sourceText, options)}</div>`)
		.join(``)
}

// One source, or a whole note, for paper
function buildPrintSingleNoteHtml(noteText, options) {
	let html = ``
	let position = 0

	for(let match of noteText.matchAll(printNotePattern)){
		html += escapeHtml(noteText.slice(position, match.index))
		position = match.index + match[0].length

		if(match[1] !== undefined){
			let mentionedPerson = persons[Number(match[1])]

			html += `${escapeHtml(mentionedPerson ? formatMentionName(mentionedPerson) : match[2] || `Unknown person`)}${buildBirthNameCueHtml(mentionedPerson)}`
		} else {
			let url = trimNoteUrl(match[0])

			position = match.index + url.length
			html += options.includeAppendix ? `${escapeHtml(getLinkLabel(url))}<sup class="reference">[${registerPrintSource(url)}]</sup>` : `<span class="url">${escapeHtml(url)}</span>`
		}
	}

	return `${html}${escapeHtml(noteText.slice(position))}`
}

// The dates under the name, the birth, the death when there is one, and the age, which is the age at death or the age today, a range such as 70-71 stays a range, and an age that makes no sense is left out
function buildPrintLifespanHtml(person) {
	let birth = getPreferredDate(person, `birth`)
	let death = getPreferredDate(person, `death`)
	let hasDeath = death != null || person.isDeceased == true
	let ageText = birth ? getAgeText(birth, hasDeath ? death : getToday()) : ``
	let parts = []

	if(birth){
		parts.push(`<span><b>b.</b> ${escapeHtml(formatDateText(birth))}</span>`)
	}

	if(hasDeath){
		let deathText = death ? formatDateText(death) : ``

		parts.push(`<span><b>d.</b> ${deathText == `` ? `date unknown` : escapeHtml(deathText)}</span>`)
	}

	if(ageText != `` && ageText != `\u26a0`){
		parts.push(`<span class="age">${hasDeath ? `aged` : `age`} ${escapeHtml(ageText)}</span>`)
	}

	return parts.join(``)
}

// The contact information under the cause of death in the header, only when it was chosen in the dialog, which starts with it off because it holds private numbers and addresses, the entries in use come first and the past ones after them, marked as past, each as a line with the type and the label on the left and the value on the right, as plain text, a web address is not numbered because it is not a source
function buildPrintContactsHtml(person, options) {
	if(!options.includeContacts){
		return ``
	}

	let contacts = [...getContactEntries(person, false), ...getContactEntries(person, true)]

	if(contacts.length == 0){
		return ``
	}

	let rowsHtml = contacts
		.map((contact) => {
			let labelText = [contactTypeLabels[contact.type], contact.label ?? ``, contact.isPast ? `past` : ``].filter((textPart) => textPart != ``).join(` \u00b7 `)

			return `<span class="contactLabel${contact.isPast ? ` past` : ``}">${escapeHtml(labelText)}</span><span class="contactValue${contact.isPast ? ` past` : ``}">${escapeHtml(contact.value)}</span>`
		})
		.join(``)

	return `<div class="contacts"><div class="contactHeading">Contact information</div>${rowsHtml}</div>`
}

function buildPrintHeaderHtml(person, options) {
	let profilePhoto = getProfilePhoto(person)
	let photoUrl = options.includePhoto && profilePhoto ? photoUrlCache.get(profilePhoto.id) : null

	return `<header class="dossierHeader"><div class="silhouette ${photoUrl ? `hasPhoto ` : ``}${escapeHtml(getPreferredGender(person)?.value ?? `unknown`)}">${photoUrl ? `<img alt="" src="${photoUrl}" style="${buildPhotoCropStyle(profilePhoto)}">` : ``}</div><div class="identity"><div class="name">${buildNameHtml(getPreferredName(person))}</div><div class="dates">${buildPrintLifespanHtml(person)}</div>${options.includeCauseOfDeath && person.causeOfDeath ? `<div class="causeOfDeath">Cause of death: ${escapeHtml(person.causeOfDeath)}</div>` : ``}${buildPrintContactsHtml(person, options)}</div></header>`
}

function buildPrintBiographyHtml(person, options) {
	if(!options.includeBiography || !person.note){
		return ``
	}

	return `<section class="biography"><h2>Biography</h2><div class="note">${buildPrintNoteHtml(person.note, options)}</div></section>`
}

// The years of a relative as short as they can be, the two years of a life, b. for a living person, and d. when only the death is known
function getPrintLifespanText(relative) {
	let birthYear = getPreferredDate(relative, `birth`)?.year ?? null
	let death = getDeathDate(relative)
	let deathYear = death?.year ?? null

	if(birthYear != null && deathYear != null){
		return `${birthYear}\u2013${deathYear}`
	}

	if(birthYear != null){
		return death ? `${birthYear}\u2013?` : `b. ${birthYear}`
	}

	return deathYear != null ? `d. ${deathYear}` : ``
}

// The kind of link, and for a partner the union and the separation as they are on the profile, married with its year, a partner since a year, and separated with the years of the link
function getPrintRelationDetailText(role, variant) {
	let subtypeText = variant.subtype == `unknown` ? `` : relationSubtypeLabels[variant.subtype] ?? ``
	let startText = variant.date?.year != null ? formatDateText(variant.date) : ``
	let endText = variant.subtype == `separated` && variant.endDate?.year != null ? formatDateText(variant.endDate) : ``
	let rangeText = ``

	if(role == `partners`){
		rangeText = variant.subtype == `separated` ? [startText, endText].filter((text) => text != ``).join(` \u2013 `) : startText == `` ? `` : variant.subtype == `partner` ? `since ${startText}` : startText
	}

	return [subtypeText, rangeText, variant.isAutoInferred ? `inferred` : ``].filter((text) => text != ``).join(` \u00b7 `)
}

function buildPrintRelationItemHtml(item, role, options) {
	let lifespanText = item.relative ? getPrintLifespanText(item.relative) : ``
	let detailText = getPrintRelationDetailText(role, item.variant)
	let noteHtml = options.includeAppendix && item.variant.note ? `<div class="itemNote">${buildPrintNoteHtml(item.variant.note, options)}</div>` : ``

	return `<div class="item"><div class="line"><span class="label">${escapeHtml(getRelationEntryLabel(item.entry))}${item.relative ? buildBirthNameCueHtml(item.relative) : ``}</span>${lifespanText == `` ? `` : `<span class="years">${escapeHtml(lifespanText)}</span>`}${detailText == `` ? `` : `<span class="detail">${escapeHtml(detailText)}</span>`}</div>${noteHtml}</div>`
}

// Parents, siblings, partners and children, each list from the oldest to the youngest by birth year, partners by the year of the union first, a relative with no year goes last, and a list with nobody in it is left out
function buildPrintRelationsHtml(person, options) {
	if(!options.includeRelations){
		return ``
	}

	let groupsHtml = relationRoles
		.map((role) => {
			let items = (person.relations?.[role] ?? [])
				.map((entry) => ({
					entry : entry,
					relative : entry.personId == null ? null : persons[Number(entry.personId)],
					variant : isRenderableRelationEntry(entry) ? getPreferredRelationVariant(entry) : null
				}))
				.filter((item) => item.variant)
				.map((item) => ({
					...item,
					sortYear : (role == `partners` ? item.variant.date?.year : null) ?? (item.relative ? getPreferredDate(item.relative, `birth`)?.year : null) ?? 10000
				}))
				.sort((firstItem, secondItem) => firstItem.sortYear - secondItem.sortYear)

			return items.length == 0 ? `` : `<div class="group"><h3>${escapeHtml(relationRoleLabels[role])}</h3>${items.map((item) => buildPrintRelationItemHtml(item, role, options)).join(``)}</div>`
		})
		.join(``)

	return groupsHtml == `` ? `` : `<section class="relations"><h2>Relations</h2>${groupsHtml}</section>`
}

// The places in the order of a life, Born, Lived, Died, Buried and Other, with the years and the note
function buildPrintPlacesHtml(person, options) {
	// Places are part of the life events now, so they are printed there, with their source
	return ``
}

// The life events as the island lists them, oldest first, with the filter that was chosen in the dialog, a star is a significant event and a dot is a minor one, the note and the links of a custom event are the ones of the event, and the notes of places are in the places list so they are not printed twice
function buildPrintLifeEventsHtml(person, personId, options) {
	if(!options.includeLifeEvents){
		return ``
	}

	let allEvents = getTimelineEvents(personId)
	let events = allEvents.filter((event) => options.lifeEventsFilter == `all` || event.isSignificant)

	if(events.length == 0){
		return ``
	}

	let itemsHtml = events
		.map((event) => {
			let customEvent = event.customEventId && (event.key.endsWith(`:start`) || event.key == `birth` || event.key == `death`) ? (person.customEvents ?? []).find((candidateEvent) => candidateEvent.id == event.customEventId) : null
			let noteHtml = options.includeAppendix && customEvent?.note ? `<div class="itemNote">${buildPrintNoteHtml(customEvent.note, options)}</div>` : ``

			return `<div class="item event${event.isSignificant ? ` significant` : ``}"><span class="marker">${event.isSignificant ? `\u2605` : `\u2022`}</span><span class="when">${escapeHtml(event.whenText)}</span><div class="description">${escapeHtml(event.description)}${noteHtml}</div></div>`
		})
		.join(``)

	return `<section class="lifeEvents"><h2>Life events${options.lifeEventsFilter == `all` ? `` : ` <span class="filter">significant</span>`}</h2>${options.includeLifeEventsScrubber ? buildPrintScrubberHtml(personId, allEvents, events) : ``}${itemsHtml}</section>`
}

// The line of time of the life events for paper, the lifespan as a bar with the first and last year under its ends, and a mark for each dated event that is listed, a star for a significant event and a small dot for a minor one, the line always reaches over every event, so choosing between the significant events and all of them never moves a mark, and an event of the family is lighter than an event of the person
function buildPrintScrubberHtml(personId, allEvents, visibleEvents) {
	let entry = getTimelineEntry(personId, true)
	let datedTimes = allEvents.filter((event) => event.isDated).map((event) => event.sortTime)

	if(datedTimes.length == 0 && !entry){
		return ``
	}

	let minTime = Math.min(...datedTimes, ...(entry ? [entry.startTime] : []))
	let maxTime = Math.max(...datedTimes, ...(entry ? [entry.endTime] : []))

	if(maxTime <= minTime){
		maxTime = minTime + 1
	}

	let layout = entry ? getTimelineRowLayout(entry, minTime, maxTime) : null
	let barHtml = entry ? `<div class="bar ${escapeHtml(entry.genderValue)}${entry.isLiving ? ` living` : ``}" style="left: ${layout.leftPercent}%; width: ${layout.widthPercent}%;"></div>` : ``
	let marksHtml = visibleEvents
		.filter((event) => event.isDated)
		.map((event) => `<span class="mark${event.isSignificant ? ` star` : ` minor`}${event.isOwn ? ` own` : ``}" style="left: ${roundTimelinePercent(Math.min(Math.max(((event.sortTime - minTime) / (maxTime - minTime)) * 100, 0), 100))}%;">${event.isSignificant ? `\u2605` : ``}</span>`)
		.join(``)

	return `<div class="scrubber"><div class="track">${barHtml}${marksHtml}</div><div class="ends"><span>${Math.floor(minTime)}</span><span>${Math.floor(maxTime)}</span></div></div>`
}

// The family timeline for paper, one row for the person and each relative who has known dates, the chart on the left with the years across the top and a faint line for each, the names on the right, and the years of the life beside each bar, on the side of the bar that has room, the person of the dossier is drawn darker, each row stays whole on a page
function buildPrintFamilyTimelineHtml(personId, options) {
	if(!options.includeFamilyTimeline){
		return ``
	}

	let entries = getTimelineFamilyEntries(personId)

	if(entries.length < 1){
		return ``
	}

	let timedEntries = entries.filter((entry) => !entry.isCaption)
	let minTime = Math.min(...timedEntries.map((entry) => Math.min(entry.startTime, entry.endTime)))
	let maxTime = Math.max(...timedEntries.map((entry) => Math.max(entry.startTime, entry.endTime)))

	if(maxTime <= minTime){
		maxTime = minTime + 1
	}

	let gridYears = getTimelineGridYears(minTime, maxTime)
	let getYearPercent = (year) => roundTimelinePercent(((year - minTime) / (maxTime - minTime)) * 100)
	let gridHtml = gridYears.map((gridYear) => `<div class="gridline" style="left: ${getYearPercent(gridYear)}%;"></div>`).join(``)
	let axisHtml = `<div class="row axis"><div class="chart">${gridYears.map((gridYear) => `<span class="yearLabel" style="left: ${getYearPercent(gridYear)}%;">${gridYear}</span>`).join(``)}</div><div class="person"></div></div>`
	let rowsHtml = entries
		.map((entry) => {
			// A caption of a lane is a thin line with the gridlines behind it, the name goes in the column of names, so the rows keep their places
			if(entry.isCaption){
				return `<div class="row caption${buildTimelineLaneClasses(entry)}"><div class="chart">${gridHtml}</div><div class="person">${escapeHtml(entry.name)}</div></div>`
			}

			let layout = getTimelineRowLayout(entry, minTime, maxTime)
			let yearsText = entry.isLiving ? `b. ${entry.birth.year}` : `${entry.birth.year} \u2013 ${entry.death?.year ?? `?`}`
			let barEndPercent = layout.leftPercent + layout.widthPercent
			let labelPercent = yearsText.length * 1.6 + 2
			let yearsStyle = ``
			let yearsClass = ``

			// The label goes after the bar when there is room there, before it when there is room there, and when the bar is close to both edges it goes inside the start of the bar on a white backing, so a label is never outside the chart
			if(barEndPercent + labelPercent <= 100){
				yearsStyle = `left: calc(${roundTimelinePercent(barEndPercent)}% + 1.5mm);`
			} else if(layout.leftPercent >= labelPercent){
				yearsStyle = `right: calc(${roundTimelinePercent(100 - layout.leftPercent)}% + 1.5mm);`
			} else {
				yearsStyle = `left: calc(${layout.leftPercent}% + 1mm);`
				yearsClass = ` inside`
			}

			return `<div class="row${entry.isActive ? ` active` : ``}${buildTimelineLaneClasses(entry)}"><div class="chart">${gridHtml}<div class="bar ${escapeHtml(entry.genderValue)}${entry.isLiving ? ` living` : ``}${entry.isActive ? ` active` : ``}" style="left: ${layout.leftPercent}%; width: ${layout.widthPercent}%;"></div><span class="years${yearsClass}" style="${yearsStyle}">${escapeHtml(yearsText)}</span></div><div class="person">${escapeHtml(entry.name)}${entry.laneNote ? `<span class="laneNote">${escapeHtml(entry.laneNote)}</span>` : ``}</div></div>`
		})
		.join(``)

	return `<section class="familyTimeline"><h2>Family timeline</h2>${axisHtml}${rowsHtml}</section>`
}

// Every address that was met while the other sections were built, as a numbered list, the dossier is built in order so the numbers run down the page
function buildPrintAppendixHtml(options) {
	if(!options.includeAppendix || printSourceNumbers.size == 0){
		return ``
	}

	return `<section class="sources"><h2>Sources &amp; links</h2>${[...printSourceNumbers.entries()].map(([link, number]) => `<div class="source"><span class="number">[${number}]</span><span class="address">${escapeHtml(link)}</span></div>`).join(``)}</section>`
}

// The whole dossier, the sections in the order of the page, the addresses are numbered in the order in which the notes and sources that hold them are built, and the appendix is built last
function buildPrintDossierHtml(personId, options) {
	let person = persons[personId]

	printSourceNumbers = new Map()

	let headerHtml = buildPrintHeaderHtml(person, options)
	let biographyHtml = buildPrintBiographyHtml(person, options)
	let relationsHtml = `${buildPrintRelationsHtml(person, options)}${buildPrintFamilyTimelineHtml(personId, options)}`
	let placesHtml = buildPrintPlacesHtml(person, options)
	let lifeEventsHtml = buildPrintLifeEventsHtml(person, personId, options)
	let appendixHtml = buildPrintAppendixHtml(options)

	return `${headerHtml}${biographyHtml}${relationsHtml}${placesHtml}${lifeEventsHtml}${appendixHtml}<footer class="stamp">Relation Index \u00b7 Printed ${escapeHtml(formatDateText(getToday()))}</footer>`
}

// What the dialog starts with follows the screen, a section that the person has nothing for starts off, the life events filter is the one of the island, and the dialog is only for a person who is on screen
function getDefaultPrintOptions(person) {
	return {
		includePhoto : Boolean(getProfilePhoto(person)),
		includeBiography : Boolean(person.note),
		includeCauseOfDeath : (person.causeOfDeath ?? ``) != ``,
		includeContacts : false,
		includeRelations : true,
		includeFamilyTimeline : true,
		includeLifeEvents : true,
		includeLifeEventsScrubber : true,
		lifeEventsFilter : lifeEventsShowAll ? `all` : `significant`,
		includeAppendix : true
	}
}

function readPrintOptions() {
	return {
		includePhoto : document.getElementById(`printPhoto`).checked,
		includeBiography : document.getElementById(`printBiography`).checked,
		includeCauseOfDeath : document.getElementById(`printCauseOfDeath`).checked,
		includeContacts : document.getElementById(`printContacts`).checked,
		includeRelations : document.getElementById(`printRelations`).checked,
		includeFamilyTimeline : document.getElementById(`printFamilyTimeline`).checked,
		includeLifeEvents : document.getElementById(`printLifeEvents`).checked,
		includeLifeEventsScrubber : document.getElementById(`printLifeEventsScrubber`).checked && document.getElementById(`printLifeEvents`).checked,
		lifeEventsFilter : document.getElementById(`printLifeEventsFilter`).value,
		includeAppendix : document.getElementById(`printAppendix`).checked
	}
}

// The filter only matters while the life events are on
function updatePrintDialog() {
	let isLifeEventsChecked = document.getElementById(`printLifeEvents`).checked
	let scrubberElement = document.getElementById(`printLifeEventsScrubber`)
	let isScrubberDisabled = scrubberElement.dataset.isAvailable != `true` || !isLifeEventsChecked

	document.getElementById(`printLifeEventsFilter`).disabled = !isLifeEventsChecked

	scrubberElement.disabled = isScrubberDisabled
	scrubberElement.parentElement.classList.toggle(`unavailable`, isScrubberDisabled)
}

// Opens the options for the person on screen, the answer is false when there is nobody to print, so the caller can leave the key to the browser
function openPrintDialog() {
	let person = persons[activeHistory.at(-1)]

	if(!person || isDirectoryOpen()){
		return false
	}

	let defaultOptions = getDefaultPrintOptions(person)

	document.getElementById(`printTitle`).textContent = `Print ${getNameLabel(person)}`

	for(let [elementId, isChecked, isAvailable] of [
		[`printPhoto`, defaultOptions.includePhoto, Boolean(getProfilePhoto(person)) && photoUrlCache.has(getProfilePhoto(person).id)],
		[`printBiography`, defaultOptions.includeBiography, Boolean(person.note)],
		[`printCauseOfDeath`, defaultOptions.includeCauseOfDeath, (person.causeOfDeath ?? ``) != ``],
		[`printContacts`, defaultOptions.includeContacts, getContactEntries(person, false).length + getContactEntries(person, true).length > 0],
		[`printRelations`, true, true],
		[`printFamilyTimeline`, true, getTimelineFamilyEntries(activeHistory.at(-1)).length > 0],
		[`printLifeEvents`, true, true],
		[`printLifeEventsScrubber`, true, getTimelineEvents(activeHistory.at(-1)).some((event) => event.isDated) || getTimelineEntry(activeHistory.at(-1), true) != null],
		[`printAppendix`, true, true]
	]){
		let checkboxElement = document.getElementById(elementId)

		checkboxElement.dataset.isAvailable = `${isAvailable}`
		checkboxElement.checked = isChecked && isAvailable
		checkboxElement.disabled = !isAvailable
		checkboxElement.parentElement.classList.toggle(`unavailable`, !isAvailable)
	}

	document.getElementById(`printLifeEventsFilter`).value = defaultOptions.lifeEventsFilter

	updatePrintDialog()

	document.getElementById(`printDialog`).showModal()

	return true
}

function closePrintDialog() {
	document.getElementById(`printDialog`).close()
}

// Fills #printDossier, the class on the body is what makes the stylesheet hide the rest of the page for the printer, a page with nobody on screen is left alone
function renderPrintDossier(options) {
	let personId = activeHistory.at(-1)

	if(!persons[personId] || isDirectoryOpen()){
		return false
	}

	document.getElementById(`printDossier`).innerHTML = buildPrintDossierHtml(personId, options)
	document.body.classList.add(`dossierReady`)

	return true
}

function clearPrintDossier() {
	document.getElementById(`printDossier`).innerHTML = ``
	document.body.classList.remove(`dossierReady`)
}

// The dialog is closed first, the dossier is built from the choices, and the printer dialog opens a moment later so the closed dialog is not on the paper
function printDossier(event) {
	event.preventDefault()

	let options = readPrintOptions()

	closePrintDialog()

	if(renderPrintDossier(options)){
		setTimeout(() => window.print(), 100)
	}
}

// Enter prints from anywhere in the dialog except on a button or in the list, where it keeps its own meaning
document.getElementById(`printDialog`).addEventListener(`keydown`, (event) => {
	if(event.key != `Enter` || [`BUTTON`, `SELECT`].includes(event.target.tagName)){
		return
	}

	printDossier(event)
})

// Ctrl or Cmd with P opens the dialog, it is read before the keys of the page, when another dialog is open the key is left to the browser, whose print is covered by beforeprint below, and a second press while the dialog is open only keeps the browser from printing the page itself
document.addEventListener(`keydown`, (event) => {
	if(!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() != `p`){
		return
	}

	if(document.getElementById(`printDialog`).open){
		event.preventDefault()

		return
	}

	if(document.querySelector(`dialog[open]`)){
		return
	}

	if(openPrintDialog()){
		event.preventDefault()
	}
}, true)

// The way in from the menu of the browser, with the options that the dialog would have started with, when the dialog already made the dossier it is kept as it is
window.addEventListener(`beforeprint`, () => {
	if(document.documentElement.classList.contains(`treePrint`) || document.body.classList.contains(`dossierReady`)){
		return
	}

	let person = persons[activeHistory.at(-1)]

	if(person){
		renderPrintDossier(getDefaultPrintOptions(person))
	}
})

window.addEventListener(`afterprint`, clearPrintDossier)

// Contact information of a person, this part wraps startApp, applyImport, the header and the edit dialog of the person and the search, so it comes after the note above and before the app starts, the person is { contacts : [ { type : `phone`, label : `Work`, value : `0412 345 678`, isPast : true } ] }, the type is one of phone, email, address, social and other, the label and isPast are only there when they are used, and a person with no contact is saved exactly as before, so the export and the import carry the list along with everything else

let contactTypes = [`phone`, `email`, `address`, `social`, `other`]

let contactTypeLabels = {
	phone : `Phone`,
	email : `Email`,
	address : `Address`,
	social : `Social / Web`,
	other : `Other`
}

// What the value box asks for, per type, and the kind of keyboard a phone shows for it
let contactValuePlaceholders = {
	phone : `Phone number`,
	email : `Email address`,
	address : `Street address`,
	social : `Handle or web address`,
	other : `Details`
}

let contactInputModes = {
	phone : `tel`,
	email : `email`,
	address : `text`,
	social : `text`,
	other : `text`
}

// Longer text is cut off when it is saved, an address can be long, a label is a word or two
let maxContactValueLength = 300
let maxContactLabelLength = 40

// How long the small Copied feedback stays over a pill
let contactTipMilliseconds = 1300

// The inside of the small icons, they are drawn with a line in the colour of the text, so they follow the pill
let contactIconPaths = {
	phone : `<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>`,
	email : `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>`,
	address : `<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>`,
	social : `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>`,
	other : `<circle cx="12" cy="12" r="3"/>`,
	copy : `<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>`
}

// The person whose past contacts are shown on the profile, a profile always opens with them hidden, and a timer for each pill that is showing its Copied feedback
let pastContactsPersonId = null
let contactTipTimers = new WeakMap()

function buildContactIconHtml(iconKey) {
	return `<span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${contactIconPaths[iconKey] ?? contactIconPaths.other}</svg></span>`
}

// The text of a box is one line, whatever was pasted into it, and is cut off at the longest allowed
function cleanContactText(text, maxLength) {
	return `${text ?? ``}`
		.replace(/\s+/g, ` `)
		.trim()
		.slice(0, maxLength)
		.trim()
}

// Makes the list of a person safe, an entry with no value is dropped, an unknown type becomes other, the same value of the same type that is entered twice is kept once, and a person with nothing left has no contacts at all, the cleaning can be done again and again and changes nothing the second time, so it is done on every load and import
function sanitizeContacts(person) {
	let cleanedContacts = []
	let seenKeys = new Set()

	for(let rawContact of Array.isArray(person.contacts) ? person.contacts : []){
		if(!isPlainObject(rawContact) || typeof rawContact.value != `string`){
			continue
		}

		let valueText = cleanContactText(rawContact.value, maxContactValueLength)
		let labelText = cleanContactText(rawContact.label, maxContactLabelLength)
		let typeValue = contactTypes.includes(rawContact.type) ? rawContact.type : `other`
		let isPast = rawContact.isPast === true
		let contactKey = `${typeValue}|${valueText.toLowerCase()}|${isPast}`

		if(valueText == `` || seenKeys.has(contactKey)){
			continue
		}

		seenKeys.add(contactKey)

		cleanedContacts.push({
			type : typeValue,
			...(labelText == `` ? {} : { label : labelText }),
			value : valueText,
			...(isPast ? { isPast : true } : {})
		})
	}

	if(cleanedContacts.length > 0){
		person.contacts = cleanedContacts
	} else {
		delete person.contacts
	}
}

// The entries of a person that are in use now or are past, each with its place in the saved list, because the pills on the profile find their entry by that place
function getContactEntries(person, isPast) {
	return (Array.isArray(person?.contacts) ? person.contacts : [])
		.map((contact, index) => ({
			...contact,
			index : index
		}))
		.filter((contact) => (contact.isPast === true) == isPast)
}

// The way a value can be used, a link for a phone, an email address or a web address, and nothing for the rest, which are only copied, a link is only made when the value looks right, and only web addresses are ever opened, so a pasted javascript: text can never run
function getContactWebAddress(value) {
	let valueText = value.trim()
	let addressText = ``

	if(/\s/.test(valueText)){
		return null
	}

	if(isWebAddress(valueText)){
		addressText = valueText
	} else if(/^[^\s@\/]+\.[a-z]{2,}(?:[\/?#:]\S*)?$/i.test(valueText)){
		addressText = `https://${valueText}`
	} else {
		return null
	}

	try {
		return new URL(addressText).href
	} catch {
		return null
	}
}

function getContactDialText(value) {
	let dialText = value.trim().replace(/[^\d+]/g, ``).replace(/(?!^)\+/g, ``)

	return dialText.replace(/\D/g, ``).length >= 3 ? dialText : null
}

function getContactEmailAddress(value) {
	let valueText = value.trim()

	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valueText) ? valueText : null
}

// What clicking the pill does, href is the link, isExternal opens a new tab, and hint is the tooltip, without a link the whole pill copies
function getContactAction(contact) {
	if(contact.type == `phone` && getContactDialText(contact.value)){
		return {
			href : `tel:${getContactDialText(contact.value)}`,
			isExternal : false,
			hint : `Call`
		}
	}

	if(contact.type == `email` && getContactEmailAddress(contact.value)){
		return {
			href : `mailto:${getContactEmailAddress(contact.value)}`,
			isExternal : false,
			hint : `Send email`
		}
	}

	if(contact.type == `social` && getContactWebAddress(contact.value)){
		return {
			href : getContactWebAddress(contact.value),
			isExternal : true,
			hint : `Open in a new tab`
		}
	}

	return null
}

// One pill, a link with a small copy button beside it when the value can be used as a link, and a pill that copies when it can not, every piece of text is escaped, the entry is found again by its place in the list when it is clicked, so no value is ever put in an attribute that runs code
function buildContactPillHtml(contact) {
	let action = getContactAction(contact)
	let typeLabel = contactTypeLabels[contact.type]
	let prefixHtml = contact.label ? `<span class="prefix">${escapeHtml(contact.label)}</span>` : ``
	let innerHtml = `${buildContactIconHtml(contact.type)}${prefixHtml}<span class="value">${escapeHtml(contact.value)}</span>`
	let pastClass = contact.isPast ? ` past` : ``
	let tipHtml = `<span class="copiedTip"></span>`

	if(action){
		let targetAttributes = action.isExternal ? ` target="_blank" rel="noopener noreferrer"` : ``

		return `<span class="contactPill ${escapeHtml(contact.type)}${pastClass}" data-contact-index="${contact.index}"><a class="contactLink" href="${escapeHtml(action.href)}"${targetAttributes} title="${escapeHtml(`${typeLabel} \u00b7 ${action.hint}`)}">${innerHtml}</a><span class="contactCopy" title="Copy" onclick="copyContactFromPill(this)">${buildContactIconHtml(`copy`)}</span>${tipHtml}</span>`
	}

	return `<span class="contactPill ${escapeHtml(contact.type)}${pastClass} clickable" data-contact-index="${contact.index}" title="${escapeHtml(`${typeLabel} \u00b7 Click to copy`)}" onclick="copyContactFromPill(this)">${innerHtml}${tipHtml}</span>`
}

// Copies with the clipboard of the browser, and when that is not allowed, as on a page that is opened from a file, with a hidden text box, the answer says whether it worked
async function copyTextToClipboard(text) {
	try {
		await navigator.clipboard.writeText(text)

		return true
	} catch {
		// the clipboard of the browser is not allowed here, the older way below is tried
	}

	let textareaElement = document.createElement(`textarea`)
	let didCopy = false

	textareaElement.value = text
	textareaElement.style.opacity = `0`
	textareaElement.style.position = `fixed`

	document.body.appendChild(textareaElement)

	textareaElement.select()

	try {
		didCopy = document.execCommand(`copy`)
	} catch {
		didCopy = false
	}

	textareaElement.remove()

	return didCopy
}

// The small tip over the pill, it goes away by itself, and a second copy while it is showing starts the time again
function showContactTip(pillElement, tipText) {
	let tipElement = pillElement.querySelector(`.copiedTip`)

	if(!tipElement){
		return
	}

	tipElement.textContent = tipText
	tipElement.classList.add(`visible`)

	clearTimeout(contactTipTimers.get(pillElement))

	contactTipTimers.set(pillElement, setTimeout(() => tipElement.classList.remove(`visible`), contactTipMilliseconds))
}

async function copyContactFromPill(element) {
	let pillElement = element.closest(`.contactPill`)
	let contact = persons[activeHistory.at(-1)]?.contacts?.[Number(pillElement?.dataset.contactIndex)]

	if(!contact){
		return
	}

	showContactTip(pillElement, (await copyTextToClipboard(contact.value)) ? `Copied` : `Copy failed`)
}

function togglePastContacts() {
	let personId = activeHistory.at(-1)

	pastContactsPersonId = pastContactsPersonId === personId ? null : personId

	renderPersonAbout()
}

// The pills go above the note in the header island, a person with only a note is drawn exactly as before, a person with contacts is never drawn as blank, so the island has its edge, and the past ones stay out of sight behind a muted toggle, when the person has no content at all the edit action says that contacts can be added too
let originalRenderPersonAbout = renderPersonAbout

renderPersonAbout = () => {
	originalRenderPersonAbout()

	let aboutElement = document.getElementById(`headerAbout`)
	let personId = activeHistory.at(-1)
	let person = persons[personId]

	if(!person || isDirectoryOpen()){
		return
	}

	let activeContacts = getContactEntries(person, false)
	let pastContacts = getContactEntries(person, true)
	let editElement = aboutElement.querySelector(`.aboutEdit`)

	if(activeContacts.length == 0 && pastContacts.length == 0){
		if(aboutElement.classList.contains(`blank`) && editElement){
			editElement.innerHTML = `+ Note &amp; contacts`
		}

		return
	}

	let arePastShown = pastContactsPersonId === personId && pastContacts.length > 0
	let pastToggleHtml = pastContacts.length == 0 ? `` : `<span class="pastToggle" onclick="togglePastContacts()">${arePastShown ? `Hide past contacts` : `Past contacts (${pastContacts.length})`}</span>`
	let pastHtml = arePastShown ? pastContacts.map(buildContactPillHtml).join(``) : ``

	aboutElement.classList.remove(`blank`)

	if(editElement && editElement.textContent.startsWith(`+`)){
		editElement.textContent = `edit`
	}

	aboutElement.querySelector(`.top`)?.insertAdjacentHTML(`afterend`, `<div class="contacts">${activeContacts.map(buildContactPillHtml).join(``)}${pastToggleHtml}${pastHtml}</div>`)
}

// The rows of the edit dialog, each row is a type, a value, a remove cross, and under them a label and the Past box, the row at the end is always an empty one, as soon as it is typed into another empty one is added under it, the extra line of an empty row is hidden, and the cross is only there on a row with something in it
function buildContactRowHtml(contact) {
	let typeOptionsHtml = contactTypes
		.map((contactType) => `<option value="${contactType}"${contactType == contact.type ? ` selected` : ``}>${escapeHtml(contactTypeLabels[contactType])}</option>`)
		.join(``)
	let isBlank = contact.value == ``

	return `<div class="contactRow${isBlank ? ` blank` : ``}"><div class="main"><select class="type" aria-label="Type">${typeOptionsHtml}</select><input class="value" type="text" inputmode="${contactInputModes[contact.type]}" maxlength="${maxContactValueLength}" placeholder="${escapeHtml(contactValuePlaceholders[contact.type])}" value="${escapeHtml(contact.value)}" autocomplete="off" autocapitalize="off" spellcheck="false"><span class="remove" title="Remove" onclick="removeContactRow(this)">\u00d7</span></div><div class="options"><input class="label" type="text" maxlength="${maxContactLabelLength}" placeholder="${contact.type == `other` ? `Label (e.g. Fax)` : `Label (e.g. Work)`}" value="${escapeHtml(contact.label ?? ``)}" autocomplete="off"><label class="past"><input type="checkbox"${contact.isPast ? ` checked` : ``}>Past</label></div></div>`
}

function renderPersonContactRows(contacts) {
	let lastType = contacts.at(-1)?.type ?? `phone`

	document.getElementById(`personContactRows`).innerHTML = [
		...contacts,
		{
			type : lastType,
			value : ``
		}
	]
		.map(buildContactRowHtml)
		.join(``)
}

function getContactRowElements() {
	return [...document.getElementById(`personContactRows`).querySelectorAll(`.contactRow`)]
}

// A type that is chosen changes what the value box asks for, the text that is already typed is kept
function updateContactRowPlaceholders(rowElement) {
	let typeValue = rowElement.querySelector(`.type`).value
	let valueElement = rowElement.querySelector(`.value`)

	valueElement.placeholder = contactValuePlaceholders[typeValue]
	valueElement.inputMode = contactInputModes[typeValue]

	rowElement.querySelector(`.label`).placeholder = typeValue == `other` ? `Label (e.g. Fax)` : `Label (e.g. Work)`
}

// The list always ends with one empty row, the new one starts with the type of the row before it, because people tend to enter several of a kind in a row, and an empty row that is left behind at the end is taken away when the cursor is not in it
function ensureTrailingContactRow() {
	let containerElement = document.getElementById(`personContactRows`)
	let rowElements = getContactRowElements()
	let lastRowElement = rowElements.at(-1)

	if(!lastRowElement || !lastRowElement.classList.contains(`blank`)){
		containerElement.insertAdjacentHTML(`beforeend`, buildContactRowHtml({
			type : lastRowElement?.querySelector(`.type`).value ?? `phone`,
			value : ``
		}))

		return
	}

	let previousRowElement = rowElements.at(-2)

	if(previousRowElement && previousRowElement.classList.contains(`blank`) && !lastRowElement.contains(document.activeElement)){
		lastRowElement.remove()
	}
}

function handleContactRowInput(event) {
	let rowElement = event.target.closest(`.contactRow`)

	if(!rowElement){
		return
	}

	if(event.target.classList.contains(`type`)){
		updateContactRowPlaceholders(rowElement)
	}

	rowElement.classList.toggle(`blank`, rowElement.querySelector(`.value`).value.trim() == ``)

	ensureTrailingContactRow()
}

// An empty row in the middle of the list is taken away when the cursor leaves it, the check waits a moment so the row that gets the cursor next is known
function handleContactRowFocusOut(event) {
	let rowElement = event.target.closest(`.contactRow`)

	if(!rowElement){
		return
	}

	setTimeout(() => {
		if(!rowElement.isConnected || rowElement.contains(document.activeElement)){
			return
		}

		let rowElements = getContactRowElements()

		if(rowElement.classList.contains(`blank`) && rowElements.length > 1 && rowElement !== rowElements.at(-1)){
			rowElement.remove()
		}

		ensureTrailingContactRow()
	}, 0)
}

function removeContactRow(removeElement) {
	removeElement.closest(`.contactRow`)?.remove()

	ensureTrailingContactRow()
}

// What is in the rows, in the order of the rows, nothing is cleaned here, sanitizeContacts does that
function readPersonContactRows() {
	return getContactRowElements().map((rowElement) => ({
		type : rowElement.querySelector(`.type`).value,
		label : rowElement.querySelector(`.label`).value,
		value : rowElement.querySelector(`.value`).value,
		isPast : rowElement.querySelector(`.past>input`).checked
	}))
}

let contactEditorElement = document.getElementById(`personContactRows`)

contactEditorElement.addEventListener(`input`, handleContactRowInput)
contactEditorElement.addEventListener(`change`, handleContactRowInput)
contactEditorElement.addEventListener(`focusout`, handleContactRowFocusOut)

// The edit dialog of the person opens with the rows of the person, nothing is changed until Save is pressed, and Save takes the rows before the dialog saves and draws the profile again, which is also what shows the new pills
let originalOpenPersonDetails = openPersonDetails

openPersonDetails = () => {
	originalOpenPersonDetails()

	let person = persons[personDetailsPersonId]

	if(person){
		renderPersonContactRows(person.contacts ?? [])
	}
}

let originalSavePersonDetails = savePersonDetails

savePersonDetails = (event) => {
	let person = persons[personDetailsPersonId]

	if(person){
		person.contacts = readPersonContactRows()

		sanitizeContacts(person)
	}

	originalSavePersonDetails(event)
}

// Phone numbers are searched by their digits as well, so 0412345678 finds 0412 345 678, the other types are searched as typed
function isContactMatchingTerm(contact, term) {
	let valueText = contact.value.toLowerCase()

	if(valueText.includes(term)){
		return true
	}

	if((contact.type == `phone` || contact.type == `other`) && /^[\d()+.\-]+$/.test(term) && term.replace(/\D/g, ``).length >= 3){
		return valueText.replace(/\D/g, ``).includes(term.replace(/\D/g, ``))
	}

	return false
}

// A person is found by an active contact, a word is satisfied by the name or by a contact, so a name and a part of a number can be typed together, and at least one word has to come from a contact, a person who is found by name already keeps the place in the list and only gets the contacts that matched, the past contacts are not searched, only the main search box looks here, the dialogs of relations keep their own matching
let previousFindPersonMatchesForContacts = findPersonMatches

findPersonMatches = (terms) => {
	let matches = previousFindPersonMatchesForContacts(terms)

	if(!isMainSearchQuery(terms)){
		return matches
	}

	let matchedIds = new Set(matches.map((match) => `${match.id}`))
	let extraMatches = []

	for(let [id, person] of Object.entries(persons)){
		let activeContacts = getContactEntries(person, false)

		if(activeContacts.length == 0){
			continue
		}

		let matchedContacts = activeContacts.filter((contact) => terms.some((term) => isContactMatchingTerm(contact, term)))

		if(matchedContacts.length == 0){
			continue
		}

		if(matchedIds.has(id)){
			let existingMatch = matches.find((match) => `${match.id}` == id)

			existingMatch.matchedContacts = matchedContacts

			continue
		}

		let preferredName = getPreferredName(person)
		let nameTexts = [preferredName, ...(person.names?.variants ?? [])].map((name) => formatNameSearchText(name).toLowerCase())
		let isEveryTermFound = terms.every((term) => nameTexts.some((nameText) => nameText.includes(term)) || activeContacts.some((contact) => isContactMatchingTerm(contact, term)))

		if(!isEveryTermFound){
			continue
		}

		extraMatches.push({
			id : id,
			text : formatNameTextWithBirth(preferredName),
			isPreferred : true,
			label : getNameLabel(person),
			matchedContacts : matchedContacts
		})
	}

	return [...matches, ...extraMatches].sort((firstMatch, secondMatch) => firstMatch.text.localeCompare(secondMatch.text))
}

// The contacts that matched are lines of their own at the bottom of the result, in the muted small style of the kind line, with the typed words marked, a result with no matching contact is drawn exactly as before
let previousBuildSearchResultHtmlForContacts = buildSearchResultHtml

buildSearchResultHtml = (match, terms) => {
	let resultHtml = previousBuildSearchResultHtmlForContacts(match, terms)

	if(!match.matchedContacts || match.matchedContacts.length == 0){
		return resultHtml
	}

	let contactsHtml = match.matchedContacts
		.map((contact) => `<div class="contactMatch">${buildContactIconHtml(contact.type)}<span class="value">${buildHighlightHtml(contact.value, terms)}</span></div>`)
		.join(``)

	return resultHtml.replace(/<\/div>$/, `${contactsHtml}</div>`)
}

// An import and the start clean the contacts of every person first, so a hand-edited file can not break the page
let originalApplyImportForContacts = applyImport

applyImport = (data) => {
	Object.values(data.persons).forEach(sanitizeContacts)

	originalApplyImportForContacts(data)
}

let originalStartAppForContacts = startApp

startApp = () => {
	Object.values(persons).forEach(sanitizeContacts)

	originalStartAppForContacts()
}

// The cause of death of a person, one optional line of text kept on the person as causeOfDeath, this part wraps startApp and applyImport, so it comes before the app starts, the line is typed in the dialog of the death date, shown under the death date on the profile, searched, checked by the audit when there is a cause and no death date, and printed only when the print dialog says so, a person with no cause has no property at all, so the saved data and the export are the same as before, and the line is saved with the rest of the person, so it is in the export and comes back with an import

let maxCauseOfDeathLength = 200

// One line, whatever was typed or pasted into it, with the spaces made one and cut off at the longest allowed
function cleanCauseOfDeath(text) {
	return `${text ?? ``}`
		.replace(/\s+/g, ` `)
		.trim()
		.slice(0, maxCauseOfDeathLength)
		.trim()
}

// Makes the cause of a person safe, a cause that is not text or is empty is taken away, the cleaning can be done again and changes nothing the second time, so it is done on every start and import
function sanitizeCauseOfDeath(person) {
	let causeText = typeof person.causeOfDeath == `string` ? cleanCauseOfDeath(person.causeOfDeath) : ``

	if(causeText == ``){
		delete person.causeOfDeath
	} else {
		person.causeOfDeath = causeText
	}
}

let originalApplyImportForCause = applyImport

applyImport = (data) => {
	Object.values(data.persons).forEach(sanitizeCauseOfDeath)

	originalApplyImportForCause(data)
}

let originalStartAppForCause = startApp

startApp = () => {
	Object.values(persons).forEach(sanitizeCauseOfDeath)

	originalStartAppForCause()
}

// The cause is under the death date in the header, in fine grey text, clicking it opens the dialog of the death date, where it is typed, a person with a cause and no death date still shows it, under the other dates, and the audit says what is missing
let originalBuildLifespanHtmlForCause = buildLifespanHtml

buildLifespanHtml = (person) => {
	let causeText = person.causeOfDeath ?? ``

	return `${originalBuildLifespanHtmlForCause(person)}${causeText == `` ? `` : `<span class="causeOfDeath" onclick="editDeath()" title="Cause of death">${escapeHtml(causeText)}</span>`}`
}

// The box for the cause is in the dialog of the dates, under the boxes of the date, and is only there on the death side, it is filled when the dialog opens, and what is typed is only kept when Save works, a date that is wrong keeps the dialog open and the cause as it was
let originalShowDateKindForCause = showDateKind

showDateKind = (kind) => {
	originalShowDateKindForCause(kind)

	document.getElementById(`dateCauseOfDeath`).hidden = kind == `birth`
}

let originalEditDateForCause = editDate

editDate = (kind) => {
	originalEditDateForCause(kind)

	document.getElementById(`dateCauseOfDeath`).value = persons[activeHistory.at(-1)]?.causeOfDeath ?? ``
}

let originalSaveDateForCause = saveDate

saveDate = (event) => {
	let person = persons[activeHistory.at(-1)]
	let previousCause = person?.causeOfDeath

	if(person){
		person.causeOfDeath = document.getElementById(`dateCauseOfDeath`).value

		sanitizeCauseOfDeath(person)
	}

	originalSaveDateForCause(event)

	if(person && document.getElementById(`dateDialog`).open){
		if(previousCause === undefined){
			delete person.causeOfDeath
		} else {
			person.causeOfDeath = previousCause
		}
	}
}

// A person is found by their cause of death, a word is satisfied by the name or by the cause, so a name and a cause can be typed together, and at least one word has to come from the cause, a person who is found by name already keeps the place in the list and only gets the cause that matched, only the main search box looks here
let previousFindPersonMatchesForCause = findPersonMatches

findPersonMatches = (terms) => {
	let matches = previousFindPersonMatchesForCause(terms)

	if(!isMainSearchQuery(terms)){
		return matches
	}

	let normalizedTerms = terms.map(normalizeNameText)
	let matchedIds = new Set(matches.map((match) => `${match.id}`))
	let extraMatches = []

	for(let [id, person] of Object.entries(persons)){
		if(!person.causeOfDeath){
			continue
		}

		let causeKey = normalizeNameText(person.causeOfDeath)

		if(!normalizedTerms.some((term) => causeKey.includes(term))){
			continue
		}

		if(matchedIds.has(id)){
			matches.find((match) => `${match.id}` == id).matchedCause = person.causeOfDeath

			continue
		}

		let preferredName = getPreferredName(person)
		let nameKeys = [preferredName, ...(person.names?.variants ?? [])].map((name) => normalizeNameText(formatNameSearchText(name)))

		if(!normalizedTerms.every((term) => causeKey.includes(term) || nameKeys.some((nameKey) => nameKey.includes(term)))){
			continue
		}

		extraMatches.push({
			id : id,
			text : formatNameTextWithBirth(preferredName),
			isPreferred : true,
			label : getNameLabel(person),
			matchedCause : person.causeOfDeath
		})
	}

	return [...matches, ...extraMatches].sort((firstMatch, secondMatch) => firstMatch.text.localeCompare(secondMatch.text))
}

// The cause that matched is a line of its own at the bottom of the result, in the muted small style, with the typed words marked, a result that did not match by its cause is drawn exactly as before
let previousBuildSearchResultHtmlForCause = buildSearchResultHtml

buildSearchResultHtml = (match, terms) => {
	let resultHtml = previousBuildSearchResultHtmlForCause(match, terms)

	if(!match.matchedCause){
		return resultHtml
	}

	return resultHtml.replace(/<\/div>$/, () => `<div class="causeMatch">Cause of death: ${buildHighlightHtml(match.matchedCause, terms)}</div></div>`)
}

// Everybody who has a cause of death and no death date at all, the audit lists them next to the other missing dates, clicking the row opens the person, to fill in the date or to look at the cause again
function getAuditCauseWithoutDeathItems() {
	return Object.entries(persons)
		.filter(([personId, person]) => person.causeOfDeath && getPreferredDate(person, `death`) == null)
		.map(([personId, person]) => buildAuditItem(personId, `causeWithoutDeath`, `A cause of death is recorded (${person.causeOfDeath}), but there is no death date.`))
}

auditCategories.splice(2, 0, {
	key : `causeWithoutDeath`,
	label : `Cause without death date`
})

let originalScanDatabaseAuditForCause = scanDatabaseAudit

scanDatabaseAudit = () => [...originalScanDatabaseAuditForCause(), ...getAuditCauseWithoutDeathItems()]
	.sort((firstItem, secondItem) => getAuditCategoryIndex(firstItem) - getAuditCategoryIndex(secondItem) || getNameLabel(persons[firstItem.personId]).localeCompare(getNameLabel(persons[secondItem.personId])))

// The birth name and the years of a person, written as (née Brown) and as 1842–1910 behind the name wherever people are listed or mentioned, the years are muted, in the same style as the birth name, and are written 1842\u20131910, with the side that is not known left empty, and nothing when neither is known, so two people with the same name can be told apart, they are only there in lists that can be clicked and in pickers, not in the timeline, which has the years in its bars, and not in the directory, which has its own line of years, but only when the birth name is not the family name, which is what hasDistinctBirthName of the page decides, the wrappers that put it there are put on by installNameCueWrappers, which relations.js calls once every file has been read, the cue is a muted italic span with the class birthNameCue, in the places where only plain text can be shown it is plain text in the same words

// The words of the cue for a person, nothing when the birth name is empty or the same as the family name
function getBirthNameCueText(person) {
	let name = person ? getPreferredName(person) : null

	return name && hasDistinctBirthName(name) ? `n\u00e9e ${name.birthName}` : ``
}

// The cue as html, with the birth name escaped, nothing when there is no cue
function buildBirthNameCueHtml(person) {
	let cueText = getBirthNameCueText(person)

	return cueText == `` ? `` : `<span class="birthNameCue">(${escapeHtml(cueText)})</span>`
}

// The years of a person for the cue, always the birth year and the death year with a dash between them, as 1842\u20131910, and the side that is not known is left empty, 1954\u2013 when only the birth year is known and \u20131899 when only the death year is known, and nothing at all when neither year is known
function getLifespanCueText(person) {
	let birthYear = person ? getPreferredDate(person, `birth`)?.year : null
	let deathYear = person ? getPreferredDate(person, `death`)?.year : null

	return birthYear == null && deathYear == null ? `` : `${birthYear ?? ``}\u2013${deathYear ?? ``}`
}

// The years as html, a muted span, nothing when there are no years
function buildLifespanCueHtml(person) {
	let lifespanText = getLifespanCueText(person)

	return lifespanText == `` ? `` : `<span class="lifespanCue">${escapeHtml(lifespanText)}</span>`
}

// Everything that follows a name in a list of people, the birth name and then the years
function buildPersonCueHtml(person) {
	return `${buildBirthNameCueHtml(person)}${buildLifespanCueHtml(person)}`
}

// In text that is drawn by buildHighlightHtml the years follow the name and the birth name after this separator, the form of the years is fixed, so the text can be taken apart again
let lifespanTextSeparator = ` \u00b7 `

// Puts the extensions on that wrap functions of every file, the years and the birth names behind the names of people, the wrapped functions are spread over scripts.js, relations.js, places.js and timeline.js, which are all read before this is called, from the last lines of relations.js, just before the app starts, so the first drawing already has them
function installNameCueWrappers() {
	// A relative of the relations lists, the cue follows the name, a relative who is only written as text has no birth name
	let originalBuildRelationEntryHtml = buildRelationEntryHtml

	buildRelationEntryHtml = (ownerId, role, entry) => {
		let entryHtml = originalBuildRelationEntryHtml(ownerId, role, entry)
		let cueHtml = entry.personId == null ? `` : buildPersonCueHtml(persons[entry.personId])

		return cueHtml == `` ? entryHtml : entryHtml.replace(/<span class=\"text\">[^<]*<\/span>/, (nameHtml) => `${nameHtml}${cueHtml}`)
	}

	// The people of the search results and of every list of choices come from findPersonMatches, a person whose text does not show the birth name yet gets it behind the name, and then the years, and the text of the search results and the pickers is drawn by buildHighlightHtml, which draws the birth name and the years at the end of the text in the muted style and highlights only the name before them
	let previousFindPersonMatches = findPersonMatches

	findPersonMatches = (terms) => previousFindPersonMatches(terms).map((match) => {
		let person = persons[Number(match.id)]
		let cueText = getBirthNameCueText(person)
		let lifespanText = getLifespanCueText(person)
		let text = match.text

		if(cueText != `` && !text.includes(`(n\u00e9e `)){
			text = `${text} (${cueText})`
		}

		if(lifespanText != `` && !text.includes(lifespanTextSeparator)){
			text = `${text}${lifespanTextSeparator}${lifespanText}`
		}

		return text == match.text ? match : {
			...match,
			text : text
		}
	})

	let originalBuildHighlightHtml = buildHighlightHtml

	buildHighlightHtml = (text, terms) => {
		let cueMatch = /^(.*?)( \(n\u00e9e [^)]*\))?( \u00b7 (?:\d{1,4}\u2013\d{0,4}|\u2013\d{1,4}))?$/.exec(text)

		if(!cueMatch || (!cueMatch[2] && !cueMatch[3])){
			return originalBuildHighlightHtml(text, terms)
		}

		return `${originalBuildHighlightHtml(cueMatch[1], terms)}${cueMatch[2] ? `<span class="birthNameCue">${escapeHtml(cueMatch[2].trim())}</span>` : ``}${cueMatch[3] ? `<span class="lifespanCue">${escapeHtml(cueMatch[3].slice(lifespanTextSeparator.length))}</span>` : ``}`
	}

	// The names of the family timeline are plain text, so the cue there is plain text too, in the same words, on the screen and on paper
	let originalGetTimelineFamilyEntries = getTimelineFamilyEntries

	getTimelineFamilyEntries = (personId) => originalGetTimelineFamilyEntries(personId).map((entry) => {
		if(entry.isCaption){
			return entry
		}

		let cueText = getBirthNameCueText(persons[Number(entry.personId)])

		return cueText == `` || entry.name.includes(`(${cueText})`) ? entry : {
			...entry,
			name : `${entry.name} (${cueText})`
		}
	})

	// The relations dialog is drawn by functions that set the html of their lists, so the cue is added to the rows after they have drawn, the entries of the side on show get it behind the name, the heading of the sources of the selected entry gets it behind the name, and so does the chosen other parent, the picker of the other parent already goes through the search text above
	let originalRenderRelationsEntries = renderRelationsEntries

	renderRelationsEntries = () => {
		originalRenderRelationsEntries()

		let entries = getRelationsDraftEntries()

		document.querySelectorAll(`#relationsEntries>.entry`).forEach((rowElement, index) => {
			let entry = entries[index]

			if(entry && entry.personId != null){
				// The name is its own span, so a long name is cut with dots while the birth name and the years stay whole behind it
				let textElement = rowElement.querySelector(`.text`)

				if(textElement){
					textElement.innerHTML = `<span class="nameText">${textElement.innerHTML}</span>${buildPersonCueHtml(persons[entry.personId])}`
				}
			}
		})
	}

	let originalRenderRelationsEditor = renderRelationsEditor

	renderRelationsEditor = () => {
		originalRenderRelationsEditor()

		let entry = getSelectedRelationsEntry()

		if(entry && entry.personId != null){
			document.querySelector(`#relationsVariants>.heading>span`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[entry.personId]))
		}
	}

	let originalRenderCoParentField = renderCoParentField

	renderCoParentField = () => {
		originalRenderCoParentField()

		let coParent = getSelectedCoParentChild()?.coParent

		if(coParent && coParent.personId != null){
			document.querySelector(`#relationsCoParentSelected .text`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[coParent.personId]))
		}
	}

	// The line under an entry of the relations dialog is the page's own line with what it works out, such as the dates of a marriage, drawn without the sources, which are only shown on the right
	let originalBuildRelationVariantExtraHtml = buildRelationVariantExtraHtml

	buildRelationVariantExtraHtml = (variant) => {
		let detailHtml = originalBuildRelationVariantExtraHtml({
			...variant,
			note : null,
			links : []
		})
		// The sources and their moments belong to the island of the sources on the right only, so the list of entries on the left shows the details of the link and nothing of its sources
		return detailHtml
	}

	// A birth that was never entered is drawn like a death that is known to exist but has no date, as a question mark and not as a dash, the date is the blank date of the page, so the click still opens the birth dialog
	let originalBuildDateHtml = buildDateHtml

	buildDateHtml = (labelText, date, clickText) => originalBuildDateHtml(labelText, labelText == `birth` && !date ? getBlankDate() : date, clickText)

	// The person chosen in the dialog that adds a relation, and the other parent chosen there, get their years too, the cue is added after the dialog has drawn the chosen person, a person who is new or only text has none
	let originalRenderAddRelationTarget = renderAddRelationTarget

	renderAddRelationTarget = () => {
		originalRenderAddRelationTarget()

		let target = addRelationDraft.target

		if(target && target.personId !== undefined && persons[target.personId]){
			document.querySelector(`#addRelationSelected .text`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[target.personId]))
		}
	}

	let originalRenderAddCoParent = renderAddCoParent

	renderAddCoParent = () => {
		originalRenderAddCoParent()

		let coParent = addRelationDraft.coParent

		if(coParent && coParent.personId !== undefined && persons[coParent.personId]){
			document.querySelector(`#addCoParentSelected .text`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[coParent.personId]))
		}
	}

	// A cross-reference under a birth name in the directory gets the line of years of the directory, in the style of the rows of the people, the rows of the people already have it
	let originalBuildDirectoryReferenceHtml = buildDirectoryReferenceHtml

	buildDirectoryReferenceHtml = (entry) => originalBuildDirectoryReferenceHtml(entry).replace(/<\/span><\/span><\/div>$/, () => `</span><span class="lifespan">${escapeHtml(getDirectoryLifespanText(entry.person))}</span></span></div>`)
}

// Edit Mode: a profile is read-only until Edit is clicked, then every profile is editable, through other people and after a refresh, until Stop editing is clicked, the Session Source box that takes the place of the Edit button appears with it but starts empty on every refresh and every change of person, and the button beside the empty box of the sources of a field adds the session source to the sources of what is being edited
let isEditMode = false
let sessionSourceText = ``

// While the session source is pinned it is locked and kept when the person changes, it is only held in memory, so a refresh of the page makes it unpinned and empty again
let isSessionSourcePinned = false
let editModeStorageKey = `relationIndexEditMode`

// What is kept between visits is only whether editing is on, the session source is never kept so it starts empty after a refresh
function saveEditModeState() {
	try {
		if(isEditMode){
			localStorage.setItem(editModeStorageKey, JSON.stringify({
				isEditMode : true
			}))
		} else {
			localStorage.removeItem(editModeStorageKey)
		}
	} catch {}
}

function setEditMode(isEnabled) {
	isEditMode = isEnabled

	if(!isEnabled && !isSessionSourcePinned){
		sessionSourceText = ``

		document.getElementById(`sessionSourceInput`).value = ``
	}

	updateSessionSourcePin()

	document.body.classList.toggle(`editMode`, isEnabled)
	document.getElementById(`editButton`).classList.toggle(`active`, isEnabled)
	document.getElementById(`editLabel`).textContent = isEnabled ? `Editing` : `Edit`
	document.getElementById(`sessionSource`).hidden = !isEnabled

	saveEditModeState()
	refreshSessionSourceButtons()

	// The keyboard focus is dropped so a row that was only there for editing never keeps a highlight when the mode changes
	clearProfileFocus()
}

function enterEditMode() {
	setEditMode(true)
	document.getElementById(`sessionSourceInput`).focus()
}

function exitEditMode() {
	setEditMode(false)
}

// The pencil of the toolbar turns Edit Mode on, and off again when it is on
function toggleEditMode() {
	if(isEditMode){
		exitEditMode()
	} else {
		enterEditMode()
	}
}

function updateSessionSource() {
	sessionSourceText = document.getElementById(`sessionSourceInput`).value.trim()

	updateSessionSourcePin()
	saveEditModeState()
	refreshSessionSourceButtons()
}

// Editing that was on when the page was left is on again, with an empty session source
function restoreEditMode() {
	let savedState = null

	try {
		savedState = JSON.parse(localStorage.getItem(editModeStorageKey))
	} catch {}

	if(savedState){
		isEditMode = true
		sessionSourceText = ``

		document.body.classList.add(`editMode`)
		document.getElementById(`editButton`).classList.add(`active`)
		document.getElementById(`editLabel`).textContent = `Editing`
		document.getElementById(`sessionSource`).hidden = false
		document.getElementById(`sessionSourceInput`).value = ``
	}
}

// Every function that opens an editor does nothing in read-only mode, the files that load after this one carry the same check at the top of their own editors
let blockWhenReadOnly = (originalFunction) => (...functionArguments) => isEditMode ? originalFunction(...functionArguments) : undefined

editName = blockWhenReadOnly(editName)
editGender = blockWhenReadOnly(editGender)
editDate = blockWhenReadOnly(editDate)
deletePerson = blockWhenReadOnly(deletePerson)
openPersonDetails = blockWhenReadOnly(openPersonDetails)
editProfileFocus = blockWhenReadOnly(editProfileFocus)

// Read-only keyboard navigation only stops on what can be read or followed, the name, gender, dates, headings and the dash of an empty list only exist to be edited
let originalGetProfileNavTargetsForEditMode = getProfileNavTargets

getProfileNavTargets = () => {
	let targets = originalGetProfileNavTargetsForEditMode()

	return isEditMode ? targets : targets.filter((element) => !element.matches(`#name, #gender, #lifespan > .date, .heading, .entry.empty`))
}

// The session source is emptied while editing stays on, the box and the buttons beside the sources of a field follow
function clearSessionSource() {
	if(isSessionSourcePinned || (sessionSourceText == `` && document.getElementById(`sessionSourceInput`).value == ``)){
		return
	}

	sessionSourceText = ``

	document.getElementById(`sessionSourceInput`).value = ``

	updateSessionSourcePin()
	refreshSessionSourceButtons()
}

// The pin locks the box, so what is in it cannot be edited by accident, and keeps the session source when the person changes, unpinning unlocks the box and keeps the text, which is then emptied by the next change of person like before, an empty box cannot be pinned
function toggleSessionSourcePin() {
	if(!isSessionSourcePinned && sessionSourceText == ``){
		return
	}

	isSessionSourcePinned = !isSessionSourcePinned

	updateSessionSourcePin()
}

function updateSessionSourcePin() {
	let pinButton = document.getElementById(`sessionSourcePin`)

	document.getElementById(`sessionSource`).classList.toggle(`pinned`, isSessionSourcePinned)

	document.getElementById(`sessionSourceInput`).readOnly = isSessionSourcePinned

	pinButton.setAttribute(`aria-pressed`, `${isSessionSourcePinned}`)
	pinButton.title = isSessionSourcePinned ? `Unpin session source` : `Pin session source across profiles`
	pinButton.setAttribute(`aria-label`, pinButton.title)
	pinButton.disabled = !isSessionSourcePinned && sessionSourceText == ``
}

// A different person on screen means a different source, so the session source is emptied when the person changes, showing the same person again after an edit keeps it, going to the directory counts as leaving the person
let lastViewedPersonId = null
let originalViewPersonForSessionSource = viewPerson

viewPerson = (...viewArguments) => {
	let id = Number(viewArguments[0] ?? activeHistory.at(-1))

	if(id !== lastViewedPersonId){
		clearSessionSource()
	}

	lastViewedPersonId = persons[id] ? id : null

	return originalViewPersonForSessionSource(...viewArguments)
}

restoreEditMode()
updateSessionSourcePin()

// The theme of the page, the saved choice when there is one and the choice of the system otherwise, the page is put in its theme by a small script in the head of index.html before it is drawn, and this part keeps it up to date, the theme is the attribute data-theme of the root element, which the stylesheet reads, and the saved choice is only written when the toggle is used, so a page that was never toggled follows the system
let themeStorageKey = `relationIndexTheme`

function getStoredTheme() {
	try {
		let storedTheme = localStorage.getItem(themeStorageKey)

		return storedTheme == `dark` || storedTheme == `light` ? storedTheme : null
	} catch {
		return null
	}
}

function getSystemTheme() {
	return window.matchMedia && window.matchMedia(`(prefers-color-scheme: dark)`).matches ? `dark` : `light`
}

function getActiveTheme() {
	return document.documentElement.dataset.theme == `dark` ? `dark` : `light`
}

// The button says the theme that it switches to
function updateThemeButton() {
	let isDark = getActiveTheme() == `dark`

	document.getElementById(`themeLabel`).textContent = isDark ? `Light Mode` : `Dark Mode`
	document.getElementById(`themeButton`).setAttribute(`aria-label`, isDark ? `Switch to light mode` : `Switch to dark mode`)
}

// What is drawn by script and not by the stylesheet is drawn again in the colours of the theme, the constellation of the directory and the tiles of the map
function refreshThemeLayers() {
	updateThemeButton()

	if(typeof paintConstellation == `function`){
		paintConstellation()
	}

	if(typeof updateMapTheme == `function`){
		updateMapTheme()
	}
}

function applyTheme(theme) {
	document.documentElement.dataset.theme = theme

	refreshThemeLayers()
}

function toggleTheme() {
	let nextTheme = getActiveTheme() == `dark` ? `light` : `dark`

	try {
		localStorage.setItem(themeStorageKey, nextTheme)
	} catch {}

	applyTheme(nextTheme)
}

if(window.matchMedia){
	window.matchMedia(`(prefers-color-scheme: dark)`).addEventListener(`change`, () => {
		if(getStoredTheme() == null){
			applyTheme(getSystemTheme())
		}
	})
}

updateThemeButton()

// Merging a file into the people that are already here, nothing is written until the very end, every person of the file is first matched with a person that is here or is made a new person, then every change to a person that already exists is shown on its own and accepted or skipped, and only then are the accepted changes written, Cancel at any step throws everything away, a person who is in the file and not here is added as a new person, because adding someone changes nobody who exists
let importMode = `replace`
let mergeIncomingMedia = null
let mergeButtonValues = []
let mergeResolver = null
let isMergeApplyToAll = false

function copyJson(value) {
	return JSON.parse(JSON.stringify(value))
}

// One dialog does every question of the merge, the answer is the value of the button that was pressed, and closing the dialog with Escape is the answer cancel
function askMerge(options) {
	document.getElementById(`mergeTitle`).textContent = options.title
	document.getElementById(`mergeProgress`).textContent = options.progressText ?? ``
	document.getElementById(`mergeBody`).innerHTML = options.bodyHtml
	document.getElementById(`mergeApplyAllLabel`).hidden = !options.applyToAllText
	document.getElementById(`mergeApplyAllText`).textContent = options.applyToAllText ?? ``
	document.getElementById(`mergeApplyAll`).checked = false
	document.getElementById(`mergeButtons`).innerHTML = options.buttons
		.map((button, index) => `<button type="button"${button.isPrimary ? ` class="primary"` : ``} onclick="answerMerge(${index})">${escapeHtml(button.label)}</button>`)
		.join(``)

	mergeButtonValues = options.buttons.map((button) => button.value)

	if(!document.getElementById(`mergeDialog`).open){
		document.getElementById(`mergeDialog`).showModal()
	}

	return new Promise((resolve) => {
		mergeResolver = resolve
	})
}

function answerMerge(index) {
	let resolve = mergeResolver

	isMergeApplyToAll = !document.getElementById(`mergeApplyAllLabel`).hidden && document.getElementById(`mergeApplyAll`).checked

	mergeResolver = null

	resolve?.(mergeButtonValues[index])
}

function cancelMerge() {
	let resolve = mergeResolver

	mergeResolver = null

	resolve?.(`cancel`)
}

function closeMergeDialog() {
	document.getElementById(`mergeDialog`).close()
}

// A person on one line, the name and the years
function describeMergePerson(person) {
	let birthYear = getPreferredDate(person, `birth`)?.year
	let deathYear = getPreferredDate(person, `death`)?.year
	let yearsText = birthYear == null && deathYear == null ? `` : ` (${birthYear ?? `?`}\u2013${deathYear ?? (person.isDeceased === true ? `?` : ``)})`

	return `${getNameLabel(person)}${yearsText}`
}

// The people here that a person of the file could be, they share a name, and where both have a year of birth or of death the years agree, the best ones come first, one with the same id and the same years is the best
function getMergeCandidates(incomingPerson, incomingId) {
	let incomingNameKeys = getPersonNameKeys(incomingPerson)
	let candidates = []

	for(let [existingId, existingPerson] of Object.entries(persons)){
		let existingNameKeys = getPersonNameKeys(existingPerson)

		if(![...incomingNameKeys].some((nameKey) => existingNameKeys.has(nameKey))){
			continue
		}

		let birthComparison = compareYears(getPersonYears(existingPerson, `birth`), getPersonYears(incomingPerson, `birth`))
		let deathComparison = compareYears(getPersonYears(existingPerson, `death`), getPersonYears(incomingPerson, `death`))

		if(birthComparison == `differs` || deathComparison == `differs`){
			continue
		}

		candidates.push({
			personId : Number(existingId),
			score : (birthComparison == `same` ? 2 : 0) + (deathComparison == `same` ? 2 : 0) + (Number(existingId) == incomingId ? 1 : 0)
		})
	}

	return candidates.sort((firstCandidate, secondCandidate) => secondCandidate.score - firstCandidate.score || firstCandidate.personId - secondCandidate.personId)
}

// The text of a note or a source that the existing one does not have yet, only the lines that the existing text does not already have are added after it, nothing when there is nothing new
function getMergeNoteAddition(existingNote, incomingNote) {
	let existingText = `${existingNote ?? ``}`.trim()
	let newLines = `${incomingNote ?? ``}`
		.split(`\n`)
		.map((line) => line.trim())
		.filter((line) => line != `` && !existingText.includes(line))

	if(newLines.length == 0){
		return null
	}

	return existingText == `` ? newLines.join(`\n`) : `${existingText}\n${newLines.join(`\n`)}`
}

// The sources of the file that a record here does not have yet, one entry for each source block, a source that is the same apart from case, spaces or a slash at the end is never listed twice, and the new ones go first because the newest source is always the first, nothing when there is nothing new
function getMergeSourceAddition(existingNote, incomingNote) {
	let existingTexts = splitSourceEntryTexts(existingNote)
	let newTexts = splitSourceEntryTexts(incomingNote).filter((text) => !existingTexts.some((existingText) => normalizeSourceKey(existingText) == normalizeSourceKey(text)))

	if(newTexts.length == 0){
		return null
	}

	return [...newTexts, ...existingTexts].join(`\n---\n`)
}

// After the note of a record took the sources of the file, every entry keeps the moment it had here, and an entry that has none here takes the moment that the file has for the same text, so a backup never loses a moment and never gives one to an entry that had none anywhere
function mergeSourceEntryStamps(targetRecord, incomingRecord, isLines = false) {
	let fieldName = isLines ? `noteSourceEntries` : `sourceEntries`
	let legacyFieldName = isLines ? `noteSourceAddedAt` : `sourceAddedAt`
	let incomingEntries = reconcileSourceEntries(incomingRecord.note ?? ``, incomingRecord[fieldName], incomingRecord[legacyFieldName], isLines)
	let entries = reconcileSourceEntries(targetRecord.note ?? ``, targetRecord[fieldName], targetRecord[legacyFieldName], isLines).map((entry) => {
		let incomingAddedAt = entry.addedAt ? null : findSourceEntryAddedAt(incomingEntries, entry.text)

		return incomingAddedAt ? {
			text : entry.text,
			addedAt : incomingAddedAt
		} : entry
	})

	writeSourceEntries(targetRecord, entries, fieldName)
}

function getMergeDateKey(date) {
	return `${date?.year ?? ``}-${date?.month ?? ``}-${date?.day ?? ``}`
}

// What the page works out is not carried over, a link that was only worked out is left to be worked out again here, and a link that was typed keeps what was typed
function cleanMergeVariant(variant) {
	let cleanVariant = copyJson(variant)

	delete cleanVariant.derivedFrom
	delete cleanVariant.inferenceId
	delete cleanVariant.hasInference
	delete cleanVariant.inferenceNote
	delete cleanVariant.hasConflict

	cleanVariant.isAutoInferred = false

	return cleanVariant
}

// A relation entry of the file written for this database, the person it points to is the one it was matched with or added as, an entry that points to a person who was skipped is nothing, and an entry that was only worked out is nothing
function copyMergeRelationEntry(entry, idMap) {
	let keptVariants = (entry.variants ?? []).filter((variant) => !variant.isAutoInferred)

	if(keptVariants.length == 0){
		return null
	}

	let copy = {
		variants : keptVariants.map(cleanMergeVariant),
		preferredVariantIndex : Math.max(keptVariants.indexOf(entry.variants[entry.preferredVariantIndex]), 0)
	}

	if(entry.personId != null){
		let mappedId = idMap.get(Number(entry.personId))

		if(mappedId === undefined){
			return null
		}

		copy.personId = mappedId
	} else {
		copy.text = entry.text
	}

	return copy
}

function getMergeRelationVariantKey(variant) {
	return `${variant.subtype}|${getMergeDateKey(variant.date)}|${getMergeDateKey(variant.endDate)}|${getPlaceKey(variant.place ?? ``)}`
}

function getMergeEventKey(event) {
	let kind = getEventPlaceKind(event)

	if(kind == `born` || kind == `died`){
		return `${kind}||${getPlaceKey(event.place ?? ``)}`
	}

	return `${normalizeNameText(event.title)}|${getMergeDateKey(event.date)}|${getMergeDateKey(event.endDate)}|${getPlaceKey(event.place ?? ``)}`
}

function describeMergeEvent(event) {
	return [event.title, event.date ? formatDateText(event.date) : ``, event.endDate ? `to ${formatDateText(event.endDate)}` : ``, event.place ? `in ${event.place}` : ``].filter((part) => part != ``).join(` `)
}

// Every change that the person of the file would make to the person that is here, each one is { personId, heading, text, detail, apply }, a change only adds what is missing, the three kinds are a new value (a name, a date, a gender, a contact, a relation, a life event), a source that is missing on a value that is there, and the general note and cause of death
function collectMergeChanges(existingId, existingPerson, incomingPerson, idMap, incomingPersons) {
	let changes = []
	let addChange = (heading, text, apply, detail = ``) => changes.push({
		personId : existingId,
		heading : heading,
		text : text,
		detail : detail,
		apply : apply
	})

	// The lists of names, genders, births and deaths, a value that is there already is the same value when its key is the same
	let variantLists = [
		[`names`, `Name`, (variant) => variant.firstName || variant.lastName ? `${normalizeNameText(`${variant.firstName ?? ``} ${variant.lastName ?? ``}`)}|${normalizeNameText(variant.nickname)}|${normalizeNameText(variant.birthName)}` : ``, (variant) => `the name ${[variant.firstName, variant.nickname ? `\u2018${variant.nickname}\u2019` : ``, variant.lastName, variant.birthName ? `(n\u00e9e ${variant.birthName})` : ``].filter((part) => part).join(` `)}`],
		[`gender`, `Gender`, (variant) => variant.value ?? ``, (variant) => `the gender ${variant.value}`],
		[`birth`, `Birth`, (variant) => getMergeDateKey(variant) == `--` ? `` : getMergeDateKey(variant), (variant) => `the birth date ${formatDateText(variant)}`],
		[`death`, `Death`, (variant) => getMergeDateKey(variant) == `--` ? `` : getMergeDateKey(variant), (variant) => `the death date ${formatDateText(variant)}`]
	]

	for(let [field, heading, getKey, describeVariant] of variantLists){
		let existingVariants = existingPerson[field]?.variants ?? []
		let seenKeys = new Set()

		for(let variant of incomingPerson[field]?.variants ?? []){
			let key = getKey(variant)

			if(key == `` || seenKeys.has(key)){
				continue
			}

			seenKeys.add(key)

			let matchingVariant = existingVariants.find((existingVariant) => getKey(existingVariant) == key)

			if(!matchingVariant){
				addChange(heading, `Add ${describeVariant(variant)}`, () => {
					if(!existingPerson[field]){
						existingPerson[field] = {
							preferredVariantIndex : 0,
							variants : []
						}
					}

					existingPerson[field].variants.push(copyJson(variant))
				}, variant.note ?? ``)

				continue
			}

			let noteAddition = getMergeSourceAddition(matchingVariant.note, variant.note)

			if(noteAddition){
				addChange(heading, `Add a source to ${describeVariant(matchingVariant)}`, () => {
					matchingVariant.note = noteAddition

					mergeSourceEntryStamps(matchingVariant, variant)
				}, variant.note)
			}
		}
	}

	// Deceased with no date, and the cause of death
	if(incomingPerson.isDeceased === true && existingPerson.isDeceased !== true && !getPreferredDate(existingPerson, `death`)){
		addChange(`Death`, `Mark as deceased, the date is not known`, () => {
			existingPerson.isDeceased = true
		})
	}

	if((incomingPerson.causeOfDeath ?? ``) != `` && incomingPerson.causeOfDeath != existingPerson.causeOfDeath){
		addChange(`Death`, (existingPerson.causeOfDeath ?? ``) == `` ? `Add the cause of death` : `Replace the cause of death`, () => {
			existingPerson.causeOfDeath = incomingPerson.causeOfDeath
		}, (existingPerson.causeOfDeath ?? ``) == `` ? incomingPerson.causeOfDeath : `Now: ${existingPerson.causeOfDeath}\nFile: ${incomingPerson.causeOfDeath}`)
	}

	// The general note
	let generalNoteAddition = getMergeNoteAddition(existingPerson.note, incomingPerson.note)

	if(generalNoteAddition){
		addChange(`General note`, (existingPerson.note ?? ``).trim() == `` ? `Add the general note` : `Add to the general note`, () => {
			existingPerson.note = generalNoteAddition

			mergeSourceEntryStamps(existingPerson, incomingPerson, true)
		}, incomingPerson.note)
	}

	// Contacts
	let getContactKey = (contact) => `${contact.type}|${`${contact.value}`.toLowerCase()}|${contact.isPast === true}`

	for(let contact of incomingPerson.contacts ?? []){
		if((existingPerson.contacts ?? []).some((existingContact) => getContactKey(existingContact) == getContactKey(contact))){
			continue
		}

		addChange(`Contact`, `Add the ${contact.isPast ? `past ` : ``}contact ${contact.type}: ${contact.value}`, () => {
			existingPerson.contacts = [...(existingPerson.contacts ?? []), copyJson(contact)]
		})
	}

	// Relations, each entry points to a person of this database, or is a plain text
	let roleNames = {
		parents : `parent`,
		siblings : `sibling`,
		partners : `partner`,
		children : `child`
	}

	for(let role of relationRoles){
		for(let incomingEntry of incomingPerson.relations?.[role] ?? []){
			let copy = copyMergeRelationEntry(incomingEntry, idMap)

			if(!copy || copy.personId === existingId){
				continue
			}

			let targetLabel = copy.personId == null ? copy.text : describeMergePerson(persons[copy.personId] ?? incomingPersons[incomingEntry.personId] ?? {})
			let isSameEntry = (entry) => copy.personId == null ? entry.personId == null && normalizeNameText(entry.text) == normalizeNameText(copy.text) : entry.personId === copy.personId
			let existingEntry = (existingPerson.relations?.[role] ?? []).find(isSameEntry)

			if(!existingEntry){
				let isLinkedElsewhere = copy.personId != null && relationRoles.some((otherRole) => otherRole != role && (existingPerson.relations?.[otherRole] ?? []).some((entry) => entry.personId === copy.personId))

				if(isLinkedElsewhere){
					continue
				}

				addChange(`Relation`, `Add ${roleNames[role]}: ${targetLabel}`, () => {
					ensureRelations(existingPerson)

					existingPerson.relations[role].push(copy)
				}, copy.variants.map((variant) => [variant.subtype, variant.date ? formatDateText(variant.date) : ``, variant.place ? `in ${variant.place}` : ``].filter((part) => part != `` && part != `unknown`).join(` `)).filter((part) => part != ``).join(`\n`))

				continue
			}

			for(let variant of copy.variants){
				let matchingVariant = existingEntry.variants.find((existingVariant) => getMergeRelationVariantKey(existingVariant) == getMergeRelationVariantKey(variant))

				if(!matchingVariant){
					addChange(`Relation`, `Add a source for the ${roleNames[role]} ${targetLabel}: ${[variant.subtype, variant.date ? formatDateText(variant.date) : ``, variant.place ? `in ${variant.place}` : ``].filter((part) => part != `` && part != `unknown`).join(` `) || `no details`}`, () => {
						existingEntry.variants.push(variant)
					}, variant.note ?? ``)

					continue
				}

				let noteAddition = getMergeSourceAddition(matchingVariant.note, variant.note)

				if(noteAddition){
					addChange(`Relation`, `Add a source to the ${roleNames[role]} ${targetLabel}`, () => {
						matchingVariant.note = noteAddition

						mergeSourceEntryStamps(matchingVariant, variant)
					}, variant.note)
				}
			}
		}
	}

	// Photos, a photo of the file that is not here yet is added when the file holds its picture, it is the profile picture only when the person has none
	for(let incomingPhoto of incomingPerson.photos ?? []){
		let existingPhoto = (existingPerson.photos ?? []).find((candidatePhoto) => candidatePhoto.id == incomingPhoto.id)

		if(existingPhoto){
			let noteAddition = getMergeSourceAddition(existingPhoto.note, incomingPhoto.note)

			if(noteAddition){
				addChange(`Photo`, `Add a source to a photo${incomingPhoto.year == null ? `` : ` from ${[incomingPhoto.day, incomingPhoto.month, incomingPhoto.year].filter((part) => part != null).join(`/`)}`}`, () => {
					existingPhoto.note = noteAddition

					mergeSourceEntryStamps(existingPhoto, incomingPhoto)
				}, incomingPhoto.note)
			}

			continue
		}

		if(!mergeIncomingMedia?.[incomingPhoto.id]){
			continue
		}

		addChange(`Photo`, `Add a photo${incomingPhoto.year == null ? `, undated` : ` from ${[incomingPhoto.day, incomingPhoto.month, incomingPhoto.year].filter((part) => part != null).join(`/`)}`}${incomingPhoto.isProfile ? `, the profile picture of the file` : ``}`, () => {
			existingPerson.photos = sortPhotos([...(existingPerson.photos ?? []), {
				...copyJson(incomingPhoto),
				isProfile : incomingPhoto.isProfile && !getProfilePhoto(existingPerson)
			}])
		}, incomingPhoto.note ?? ``)

		changes.at(-1).photoId = incomingPhoto.id
	}

	// Life events, with their places
	for(let incomingEvent of incomingPerson.customEvents ?? []){
		let eventKey = getMergeEventKey(incomingEvent)
		let matchingEvent = (existingPerson.customEvents ?? []).find((existingEvent) => getMergeEventKey(existingEvent) == eventKey)

		if(!matchingEvent){
			addChange(`Life event`, `Add the life event ${describeMergeEvent(incomingEvent)}`, () => {
				existingPerson.customEvents = [...(existingPerson.customEvents ?? []), {
					...copyJson(incomingEvent),
					id : generateLifeEventId()
				}]
			}, incomingEvent.note ?? ``)

			continue
		}

		let noteAddition = getMergeSourceAddition(matchingEvent.note, incomingEvent.note)

		if(noteAddition){
			addChange(`Life event`, `Add a source to the life event ${describeMergeEvent(matchingEvent)}`, () => {
				matchingEvent.note = noteAddition

				mergeSourceEntryStamps(matchingEvent, incomingEvent)
			}, incomingEvent.note)
		}
	}

	return changes
}

// The mentions in the notes of the file point to the people of the file, so each is changed to the person it was matched with or added as, a person who was skipped is written as plain text
function remapMergeMentions(incomingPersons, idMap) {
	return JSON.parse(JSON.stringify(incomingPersons).replace(/@\[(\d+)\|([^\]]*)\]/g, (mentionText, mentionId, mentionName) => idMap.has(Number(mentionId)) ? `@[${idMap.get(Number(mentionId))}|${mentionName}]` : mentionName))
}

// Starts the merge with a file that was read and checked, the people of the file are put through the same cleaning as the people here, so both are in the same shape, then the questions begin
async function startMerge(data) {
	mergeIncomingMedia = isPlainObject(data.mediaBlobs) ? data.mediaBlobs : {}

	let incomingPersons = copyJson(data.persons)
	let previousPersons = persons

	persons = incomingPersons

	try {
		Object.values(persons).forEach(migrateDates)
		Object.values(persons).forEach(migrateNames)
		Object.values(persons).forEach(sanitizeGender)
		Object.values(persons).forEach(removeLegacyImageData)
		Object.values(persons).forEach(sanitizeRelations)
		Object.values(persons).forEach(sanitizePlaces)
		Object.values(persons).forEach(sanitizePersonExtras)
		Object.values(persons).forEach(sanitizeContacts)
		Object.values(persons).forEach(sanitizeLifeEvents)
	} finally {
		persons = previousPersons
	}

	let incomingIds = Object.keys(incomingPersons).map(Number).sort((firstId, secondId) => firstId - secondId)
	let decisions = new Map()
	let autoMatchedCount = 0
	let askedCount = 0

	// First, who is who, a person with the same id, the same name and years that agree is the same person without asking, anyone else who shares a name with someone here is asked about
	for(let incomingId of incomingIds){
		let incomingPerson = incomingPersons[incomingId]
		let candidates = getMergeCandidates(incomingPerson, incomingId)

		if(candidates.length == 0){
			decisions.set(incomingId, { type : `new` })

			continue
		}

		let isSure = candidates[0].personId == incomingId && (candidates.length == 1 || candidates[0].score > candidates[1].score)

		if(isSure){
			decisions.set(incomingId, { type : `match`, personId : incomingId })
			autoMatchedCount += 1

			continue
		}

		askedCount += 1

		let shownCandidates = candidates.slice(0, 5)
		let answer = await askMerge({
			title : `Merge: who is this person?`,
			progressText : `Person ${incomingIds.indexOf(incomingId) + 1} of ${incomingIds.length} in the file`,
			bodyHtml : `<div class="mergeChange"><div class="mergeHeading">In the file</div><div>${escapeHtml(describeMergePerson(incomingPerson))}</div></div><div class="fine">${describeCount(candidates.length, `person here shares`, `people here share`)} this name and does not disagree on the years of birth and death.</div>`,
			buttons : [
				...shownCandidates.map((candidate, index) => ({
					label : `Same as ${describeMergePerson(persons[candidate.personId])}`,
					value : `match:${candidate.personId}`,
					isPrimary : index == 0
				})),
				{ label : `Add as a new person`, value : `new` },
				{ label : `Skip this person`, value : `skip` },
				{ label : `Cancel merge`, value : `cancel` }
			]
		})

		if(answer == `cancel`){
			closeMergeDialog()

			return
		}

		decisions.set(incomingId, answer.startsWith(`match:`) ? { type : `match`, personId : Number(answer.slice(6)) } : { type : answer })
	}

	// The ids, a matched person has the id of the person here, a new person gets the next free id
	let idMap = new Map()
	let nextId = Math.max(0, ...Object.keys(persons).map(Number)) + 1

	for(let incomingId of incomingIds){
		let decision = decisions.get(incomingId)

		if(decision.type == `match`){
			idMap.set(incomingId, decision.personId)
		} else if(decision.type == `new`){
			idMap.set(incomingId, nextId)

			nextId += 1
		}
	}

	let remappedPersons = remapMergeMentions(incomingPersons, idMap)
	let newIds = incomingIds.filter((incomingId) => decisions.get(incomingId).type == `new`)
	let skippedCount = incomingIds.filter((incomingId) => decisions.get(incomingId).type == `skip`).length
	let matchedPairs = incomingIds.filter((incomingId) => decisions.get(incomingId).type == `match`).map((incomingId) => [incomingId, decisions.get(incomingId).personId])
	let changes = []

	for(let [incomingId, existingId] of matchedPairs){
		changes.push(...collectMergeChanges(existingId, persons[existingId], remappedPersons[incomingId], idMap, remappedPersons))
	}

	// Then every change to a person that is here, one at a time
	let acceptedChanges = []
	let skippedChanges = 0

	let answerForRest = null

	for(let [index, change] of changes.entries()){
		let answer = answerForRest ?? await askMerge({
			applyToAllText : index < changes.length - 1 ? `Apply to all ${changes.length - index - 1} remaining changes` : ``,
			title : `Merge: ${change.heading}`,
			progressText : `Change ${index + 1} of ${changes.length}`,
			bodyHtml : `<div class="mergeChange"><div class="mergeHeading">${escapeHtml(describeMergePerson(persons[change.personId]))}</div><div>${escapeHtml(change.text)}</div>${change.detail == `` ? `` : `<div class="mergeDetail">${escapeHtml(change.detail)}</div>`}</div>`,
			buttons : [
				{ label : `Accept`, value : `accept`, isPrimary : true },
				{ label : `Skip`, value : `skip` },
				{ label : `Cancel merge`, value : `cancel` }
			]
		})

		if(answer == `cancel`){
			closeMergeDialog()

			return
		}

		if(isMergeApplyToAll && answerForRest === null && (answer == `accept` || answer == `skip`)){
			answerForRest = answer
		}

		if(answer == `accept`){
			acceptedChanges.push(change)
		} else {
			skippedChanges += 1
		}
	}

	// Last, what will be written, and the last chance to throw it all away
	let summaryRows = [
		`<div>${describeCount(acceptedChanges.length, `change`, `changes`)} to people who are here</div>`,
		`<div>${describeCount(newIds.length, `new person`, `new people`)} added</div>`,
		`<div class="fine">${describeCount(autoMatchedCount, `person was`, `people were`)} matched by id and name without asking${askedCount > 0 ? `, ${askedCount} asked about` : ``}${skippedCount > 0 ? `, ${skippedCount} skipped` : ``}${skippedChanges > 0 ? `, ${describeCount(skippedChanges, `change`, `changes`)} skipped` : ``}</div>`
	]
	let finalAnswer = await askMerge({
		title : `Merge: apply`,
		progressText : ``,
		bodyHtml : `<div class="mergeChange">${summaryRows.join(``)}</div>`,
		buttons : [
			{ label : `Apply merge`, value : `apply`, isPrimary : true },
			{ label : `Cancel merge`, value : `cancel` }
		]
	})

	if(finalAnswer != `apply`){
		closeMergeDialog()

		return
	}

	// The pictures of the accepted photos and of the new people are written first
	let mergePhotoIds = new Set([...acceptedChanges.map((change) => change.photoId).filter((photoId) => photoId), ...newIds.flatMap((incomingId) => (remappedPersons[incomingId].photos ?? []).map((photo) => photo.id))])

	await writeImportedMedia(mergeIncomingMedia, mergePhotoIds)

	applyMerge(newIds, remappedPersons, idMap, acceptedChanges)

	closeMergeDialog()
}

// Writes the new people and the accepted changes, the whole database is cleaned the same way as after an import, the relations are worked out again around everybody who was touched, and if the browser has no room the people are put back as they were
function applyMerge(newIds, remappedPersons, idMap, acceptedChanges) {
	let previousText = JSON.stringify(persons)
	let touchedIds = new Set(acceptedChanges.map((change) => change.personId))

	try {
		for(let change of acceptedChanges){
			change.apply()
		}

		for(let incomingId of newIds){
			let newPerson = copyJson(remappedPersons[incomingId])
			let newPersonId = idMap.get(incomingId)

			if(newPerson.photos){
				newPerson.photos = newPerson.photos.filter((photo) => mergeIncomingMedia[photo.id])
			}

			if(newPerson.relations){
				for(let role of relationRoles){
					newPerson.relations[role] = (newPerson.relations[role] ?? []).map((entry) => copyMergeRelationEntry(entry, idMap)).filter((entry) => entry && entry.personId !== newPersonId)
				}

				delete newPerson.relations.blockedInferences
			}

			persons[newPersonId] = newPerson

			touchedIds.add(newPersonId)
		}

		Object.values(persons).forEach(migrateDates)
		Object.values(persons).forEach(migrateNames)
		Object.values(persons).forEach(sanitizeGender)
		Object.values(persons).forEach(removeLegacyImageData)
		Object.values(persons).forEach(sanitizeRelations)
		Object.values(persons).forEach(sanitizePlaces)
		Object.values(persons).forEach(sanitizePersonExtras)
		Object.values(persons).forEach(sanitizeContacts)
		Object.values(persons).forEach(sanitizeLifeEvents)

		for(let touchedId of touchedIds){
			runRelationInference(touchedId)
		}

		rebuildPlainTextRelationIndex()
		saveData()
	} catch(error) {
		persons = JSON.parse(previousText)

		saveData()

		closeImportDialog()
		window.alert(`The merge could not be saved and nothing was changed. ${error.message}`)

		return
	}

	closeImportDialog()
	viewPerson()
}

// A selection never starts outside the boxes that are typed in, whatever the browser does with the style rules, a double click or a drag on text selects nothing
document.addEventListener(`selectstart`, (event) => {
	let targetElement = event.target instanceof Element ? event.target : event.target?.parentElement

	if(!targetElement?.closest(`input, textarea, [contenteditable]`)){
		event.preventDefault()
	}
})

// Photos, the pictures are kept in the browser database IndexedDB, as the blobs they were uploaded as, so the storage of the page stays small and quick, and the person only holds a short description of each, { id, width, height, day, month, year, isProfile, crop }, the crop of the profile picture is the circle that is shown in the header, x and y are where its middle is and scale is its width, all as parts of the picture, so they stay true at any size
let mediaDatabasePromise = null
let photoUrlCache = new Map()

function openMediaDatabase() {
	if(!mediaDatabasePromise){
		mediaDatabasePromise = new Promise((resolve, reject) => {
			let request = indexedDB.open(`relationIndexMedia`, 1)

			request.onupgradeneeded = () => {
				request.result.createObjectStore(`photos`)
			}

			request.onsuccess = () => resolve(request.result)
			request.onerror = () => reject(request.error)
		})
	}

	return mediaDatabasePromise
}

function runMediaRequest(mode, action) {
	return openMediaDatabase().then((database) => new Promise((resolve, reject) => {
		let transaction = database.transaction(`photos`, mode)
		let request = action(transaction.objectStore(`photos`))

		transaction.oncomplete = () => resolve(request?.result)
		transaction.onerror = () => reject(transaction.error)
		transaction.onabort = () => reject(transaction.error)
	}))
}

function putPhotoBlob(photoId, blob) {
	return runMediaRequest(`readwrite`, (store) => store.put(blob, photoId))
}

function getPhotoBlob(photoId) {
	return runMediaRequest(`readonly`, (store) => store.get(photoId))
}

function deletePhotoBlob(photoId) {
	if(photoUrlCache.has(photoId)){
		URL.revokeObjectURL(photoUrlCache.get(photoId))
		photoUrlCache.delete(photoId)
	}

	return runMediaRequest(`readwrite`, (store) => store.delete(photoId))
}

// The address a picture can be shown from, made once and kept, nothing when the picture is not in the database
async function getPhotoUrl(photoId) {
	if(photoUrlCache.has(photoId)){
		return photoUrlCache.get(photoId)
	}

	try {
		let blob = await getPhotoBlob(photoId)

		if(!blob){
			return null
		}

		let url = URL.createObjectURL(blob)

		photoUrlCache.set(photoId, url)

		return url
	} catch {
		return null
	}
}

function generatePhotoId() {
	return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

// Dated photos in order of date, then the undated ones in the order they were added
function sortPhotos(photos) {
	let getKey = (photo) => photo.year * 10000 + (photo.month ?? 0) * 100 + (photo.day ?? 0)
	let datedPhotos = photos.filter((photo) => photo.year != null).sort((firstPhoto, secondPhoto) => getKey(firstPhoto) - getKey(secondPhoto))

	return [...datedPhotos, ...photos.filter((photo) => photo.year == null)]
}

// What a person written into a file by hand or by an older version may hold is made safe, only well formed photos are kept, once each, one of them at most is the profile picture, and the circle of its crop is kept inside the picture
function sanitizePhotos(person) {
	if(person.photos === undefined){
		return
	}

	let seenIds = new Set()
	let photos = []

	for(let rawPhoto of Array.isArray(person.photos) ? person.photos : []){
		if(!isPlainObject(rawPhoto) || typeof rawPhoto.id != `string` || rawPhoto.id == `` || seenIds.has(rawPhoto.id)){
			continue
		}

		seenIds.add(rawPhoto.id)

		let year = Number.isInteger(rawPhoto.year) && rawPhoto.year >= 0 && rawPhoto.year <= 9999 ? rawPhoto.year : null
		let month = year != null && Number.isInteger(rawPhoto.month) && rawPhoto.month >= 1 && rawPhoto.month <= 12 ? rawPhoto.month : null
		let day = month != null && Number.isInteger(rawPhoto.day) && rawPhoto.day >= 1 && rawPhoto.day <= getDaysInMonth(year, month) ? rawPhoto.day : null
		let crop = isPlainObject(rawPhoto.crop) ? rawPhoto.crop : {}
		let clamp = (value, minimum, maximum, fallback) => typeof value == `number` && Number.isFinite(value) ? Math.min(Math.max(value, minimum), maximum) : fallback

		let note = typeof rawPhoto.note == `string` ? rawPhoto.note.trim() : ``

		photos.push({
			id : rawPhoto.id,
			width : Number.isInteger(rawPhoto.width) && rawPhoto.width > 0 ? rawPhoto.width : null,
			height : Number.isInteger(rawPhoto.height) && rawPhoto.height > 0 ? rawPhoto.height : null,
			day : day,
			month : month,
			year : year,
			isProfile : rawPhoto.isProfile === true,
			...(note == `` ? {} : { note : note }),
			...buildSourceEntriesField(note, rawPhoto.sourceEntries, rawPhoto.sourceAddedAt),
			crop : {
				x : clamp(crop.x, 0, 1, .5),
				y : clamp(crop.y, 0, 1, .5),
				scale : clamp(crop.scale, .1, 1, .7)
			}
		})
	}

	let profileIndex = photos.findIndex((photo) => photo.isProfile)

	photos.forEach((photo, index) => {
		photo.isProfile = index == profileIndex
	})

	if(photos.length == 0){
		delete person.photos
	} else {
		person.photos = sortPhotos(photos)
	}
}

function getProfilePhoto(person) {
	return (person?.photos ?? []).find((photo) => photo.isProfile) ?? null
}

function collectPhotoIds(personsObject) {
	return new Set(Object.values(personsObject).flatMap((person) => (person.photos ?? []).map((photo) => photo.id)))
}

// Deletes the pictures from the database that no person has a description of any more
async function deleteUnreferencedPhotos(candidateIds) {
	let referencedIds = collectPhotoIds(persons)

	for(let photoId of candidateIds){
		if(!referencedIds.has(photoId)){
			try {
				await deletePhotoBlob(photoId)
			} catch {
				// A picture that cannot be deleted stays in the database and is not shown anywhere
			}
		}
	}
}

// The style of a picture inside a circle, the circle is the crop, the picture is made as large as the crop needs and moved so the middle of the crop is the middle of the circle, in parts of the circle so it is right at any size
function buildPhotoCropStyle(photo) {
	let width = photo.width ?? 1
	let height = photo.height ?? 1
	let shortSide = Math.min(width, height)
	let widthPercent = 100 * width / (photo.crop.scale * shortSide)
	let heightPercent = 100 * height / (photo.crop.scale * shortSide)

	return `height: ${heightPercent}%; left: ${50 - photo.crop.x * widthPercent}%; top: ${50 - photo.crop.y * heightPercent}%; width: ${widthPercent}%;`
}

// The picture of the header, the profile picture inside the circle with its crop, or the silhouette when there is none, the pictures are read from the database, so this draws a moment after the person is shown
let profileBadgeToken = 0

async function renderProfileBadge() {
	profileBadgeToken += 1

	let token = profileBadgeToken
	let badgeElement = document.querySelector(`#header > .silhouette`)
	let person = persons[activeHistory.at(-1)]
	let profilePhoto = getProfilePhoto(person)

	// The same picture is only moved and resized, not made again, so changing the crop is smooth
	let existingImage = badgeElement.querySelector(`img`)

	if(profilePhoto && existingImage && existingImage.dataset.photoId == profilePhoto.id){
		existingImage.style.cssText = buildPhotoCropStyle(profilePhoto)
		badgeElement.classList.add(`hasPhoto`)

		return
	}

	existingImage?.remove()

	// A person with a profile picture never shows the silhouette, it is hidden from the moment the person is shown and only comes back if the picture cannot be read, a person without one shows the silhouette
	badgeElement.classList.toggle(`hasPhoto`, Boolean(profilePhoto))

	if(!profilePhoto){
		return
	}

	let url = await getPhotoUrl(profilePhoto.id)

	if(token != profileBadgeToken){
		return
	}

	if(!url){
		badgeElement.classList.remove(`hasPhoto`)

		return
	}

	let imageElement = document.createElement(`img`)

	imageElement.alt = ``
	imageElement.dataset.photoId = profilePhoto.id
	imageElement.draggable = false
	imageElement.src = url
	imageElement.style.cssText = buildPhotoCropStyle(profilePhoto)

	badgeElement.append(imageElement)
	badgeElement.classList.add(`hasPhoto`)
}

// The viewer, the state is the person, the picture that is shown, and the frame that the circle is drawn in
let photoViewer = {
	canvasHeight : 0,
	canvasWidth : 0,
	currentId : null,
	noteTimer : null,
	personId : null,
	saveTimer : null
}

function getViewerPhotos() {
	return persons[photoViewer.personId]?.photos ?? []
}

function getViewerPhoto() {
	return getViewerPhotos().find((photo) => photo.id == photoViewer.currentId) ?? null
}

async function openPhotoViewer() {
	let personId = activeHistory.at(-1)
	let person = persons[personId]

	if(!person){
		return
	}

	photoViewer.personId = personId
	photoViewer.currentId = (getProfilePhoto(person) ?? person.photos?.[0])?.id ?? null

	document.getElementById(`photoDialog`).showModal()

	await renderPhotoViewer()
}

function closePhotoViewer() {
	savePhotoNote()

	document.getElementById(`photoDialog`).close()
}

function closePhotoViewerFromBackground(event) {
	if(event.target == document.getElementById(`photoDialog`)){
		closePhotoViewer()
	}
}

// Draws everything that depends on the picture that is shown, the counter, the arrows, the footer, and the picture with its circle
async function renderPhotoViewer() {
	let photos = getViewerPhotos()
	let photo = getViewerPhoto()
	let index = photos.indexOf(photo)
	let isEditing = isEditMode
	let stageElement = document.getElementById(`photoStage`)

	stageElement.classList.toggle(`empty`, !photo)
	document.getElementById(`photoCounter`).hidden = photos.length == 0
	document.getElementById(`photoCounter`).textContent = `${index + 1} / ${photos.length}`
	document.getElementById(`photoPrevious`).hidden = photos.length < 2
	document.getElementById(`photoNext`).hidden = photos.length < 2
	document.getElementById(`photoEmptyText`).textContent = isEditing ? `No photos yet. Upload one to start the gallery.` : `No photos yet. Upload a photo to start the gallery.`
	document.getElementById(`photoStar`).hidden = !photo
	document.getElementById(`photoStar`).classList.toggle(`active`, photo?.isProfile === true)
	document.getElementById(`photoStar`).disabled = !isEditing
	document.getElementById(`photoDelete`).hidden = !photo || !isEditing

	// The sources of the photo, written in Edit Mode and only read otherwise
	let hasNote = Boolean(photo?.note)

	document.getElementById(`photoSource`).hidden = !photo || (!isEditing && !hasNote)
	document.getElementById(`photoSource`).classList.toggle(`reading`, !isEditing)
	document.getElementById(`photoSourceView`).innerHTML = hasNote ? `${buildNoteHtml(photo.note, photo.sourceEntries)}` : ``

	if(photo && isEditing){
		document.getElementById(`photoNote`).value = photo.note ?? ``

		setSourceListEntries(document.getElementById(`photoNote`), reconcileSourceEntries(photo.note ?? ``, photo.sourceEntries, photo.sourceAddedAt))
	}

	for(let [elementId, value] of [[`photoDay`, photo?.day], [`photoMonth`, photo?.month], [`photoYear`, photo?.year]]){
		let inputElement = document.getElementById(elementId)

		inputElement.hidden = !photo
		inputElement.disabled = !isEditing
		inputElement.value = value ?? ``
		inputElement.classList.remove(`invalid`)
	}

	if(!photo){
		document.getElementById(`photoBase`).removeAttribute(`src`)
		document.getElementById(`photoLit`).removeAttribute(`src`)
		layoutPhotoStage()

		return
	}

	let url = await getPhotoUrl(photo.id)

	if(photoViewer.currentId != photo.id){
		return
	}

	document.getElementById(`photoMissing`).hidden = Boolean(url)

	if(!url){
		document.getElementById(`photoBase`).removeAttribute(`src`)
		document.getElementById(`photoLit`).removeAttribute(`src`)
		document.getElementById(`photoCanvas`).hidden = true

		return
	}

	document.getElementById(`photoCanvas`).hidden = false

	let baseElement = document.getElementById(`photoBase`)
	let stageUrl = await getPhotoStageUrl(photo)

	if(photoViewer.currentId != photo.id){
		return
	}

	// The picture under the circle is the dark grey copy when the photo is the profile picture
	let baseUrl = photo.isProfile ? await getPhotoDimUrl(photo, stageUrl) : stageUrl

	if(photoViewer.currentId != photo.id){
		return
	}

	if(document.getElementById(`photoLit`).getAttribute(`src`) != stageUrl){
		document.getElementById(`photoLit`).onload = () => layoutPhotoCircle()
		document.getElementById(`photoLit`).src = stageUrl
	}

	if(baseElement.getAttribute(`src`) == baseUrl){
		layoutPhotoStage()
	} else {
		baseElement.onload = () => layoutPhotoStage()
		baseElement.src = baseUrl
	}
}

// A picture that is very large is shown in the viewer as a smaller copy made once, drawing and clipping a picture of many millions of pixels on every move is what makes dragging slow, the original stays in the database for the export and the header
let photoPreviewCache = new Map()

async function getPhotoStageUrl(photo) {
	if(photoPreviewCache.has(photo.id)){
		return photoPreviewCache.get(photo.id)
	}

	let originalUrl = await getPhotoUrl(photo.id)

	if(!originalUrl || Math.max(photo.width ?? 0, photo.height ?? 0) <= 1800){
		return originalUrl
	}

	try {
		let bitmap = await createImageBitmap(await getPhotoBlob(photo.id))
		let ratio = 1800 / Math.max(bitmap.width, bitmap.height)
		let canvasElement = document.createElement(`canvas`)

		canvasElement.width = Math.round(bitmap.width * ratio)
		canvasElement.height = Math.round(bitmap.height * ratio)
		canvasElement.getContext(`2d`).drawImage(bitmap, 0, 0, canvasElement.width, canvasElement.height)
		bitmap.close?.()

		let previewBlob = await new Promise((resolve) => canvasElement.toBlob(resolve, `image/jpeg`, .92))
		let previewUrl = previewBlob ? URL.createObjectURL(previewBlob) : originalUrl

		photoPreviewCache.set(photo.id, previewUrl)

		return previewUrl
	} catch {
		return originalUrl
	}
}

// The part of the picture outside the circle is a copy that is made grey and dark once, with the pixels, and not by a style that the browser has to apply again, a filter on a large picture under a moving circle was drawn again on every frame, which is what made the circle slow
let photoDimCache = new Map()

async function getPhotoDimUrl(photo, stageUrl) {
	if(photoDimCache.has(photo.id)){
		return photoDimCache.get(photo.id)
	}

	try {
		let imageElement = new Image()

		imageElement.src = stageUrl

		await imageElement.decode()

		let ratio = Math.min(1, 1200 / Math.max(imageElement.naturalWidth, imageElement.naturalHeight))
		let canvasElement = document.createElement(`canvas`)

		canvasElement.width = Math.max(1, Math.round(imageElement.naturalWidth * ratio))
		canvasElement.height = Math.max(1, Math.round(imageElement.naturalHeight * ratio))

		let context = canvasElement.getContext(`2d`)

		context.drawImage(imageElement, 0, 0, canvasElement.width, canvasElement.height)

		let imageData = context.getImageData(0, 0, canvasElement.width, canvasElement.height)
		let pixels = imageData.data

		for(let index = 0; index < pixels.length; index += 4){
			let grey = (pixels[index] * .299 + pixels[index + 1] * .587 + pixels[index + 2] * .114) * .4

			pixels[index] = grey
			pixels[index + 1] = grey
			pixels[index + 2] = grey
		}

		context.putImageData(imageData, 0, 0)

		let dimBlob = await new Promise((resolve) => canvasElement.toBlob(resolve, `image/jpeg`, .85))
		let dimUrl = dimBlob ? URL.createObjectURL(dimBlob) : stageUrl

		photoDimCache.set(photo.id, dimUrl)

		return dimUrl
	} catch {
		return stageUrl
	}
}

// The canvas is as large as the picture is drawn, so the circle can be kept inside it, the circle is only there for the profile picture, outside it the picture is dark and grey, inside it is as it is
function layoutPhotoStage() {
	let photo = getViewerPhoto()
	let stageElement = document.getElementById(`photoStage`)
	let canvasElement = document.getElementById(`photoCanvas`)
	let baseElement = document.getElementById(`photoBase`)

	if(!photo || !baseElement.naturalWidth){
		return
	}

	let stageWidth = stageElement.clientWidth
	let stageHeight = stageElement.clientHeight
	let fit = Math.min(stageWidth / baseElement.naturalWidth, stageHeight / baseElement.naturalHeight)

	photoViewer.canvasWidth = baseElement.naturalWidth * fit
	photoViewer.canvasHeight = baseElement.naturalHeight * fit

	canvasElement.style.height = `${photoViewer.canvasHeight}px`
	canvasElement.style.width = `${photoViewer.canvasWidth}px`

	// A picture that was stored without its size gets it now
	if(!photo.width || !photo.height){
		photo.width = baseElement.naturalWidth
		photo.height = baseElement.naturalHeight

		saveData()
	}

	let isProfile = photo.isProfile === true

	canvasElement.classList.toggle(`masked`, isProfile)
	canvasElement.classList.toggle(`editable`, isProfile && isEditMode)
	document.getElementById(`photoRing`).hidden = !isProfile
	document.getElementById(`photoScaleBox`).hidden = !isProfile || !isEditMode

	if(isProfile){
		// The canvas of the circle has as many pixels as the screen can show, so the ring is sharp
		let ringElement = document.getElementById(`photoRing`)
		let pixelRatio = window.devicePixelRatio || 1

		if(ringElement.width != Math.round(photoViewer.canvasWidth * pixelRatio) || ringElement.height != Math.round(photoViewer.canvasHeight * pixelRatio)){
			ringElement.width = Math.round(photoViewer.canvasWidth * pixelRatio)
			ringElement.height = Math.round(photoViewer.canvasHeight * pixelRatio)
		}

		document.getElementById(`photoScale`).value = Math.round(photo.crop.scale * 100)

		layoutPhotoCircle()
	}
}

// Keeps the circle inside the picture, and puts the ring, and the clip of the colour picture, where the crop says
function layoutPhotoCircle() {
	let photo = getViewerPhoto()

	if(!photo?.isProfile){
		return
	}

	let diameter = photo.crop.scale * Math.min(photoViewer.canvasWidth, photoViewer.canvasHeight)
	let radius = diameter / 2

	photo.crop.x = Math.min(Math.max(photo.crop.x, radius / photoViewer.canvasWidth), 1 - radius / photoViewer.canvasWidth)
	photo.crop.y = Math.min(Math.max(photo.crop.y, radius / photoViewer.canvasHeight), 1 - radius / photoViewer.canvasHeight)

	// The circle is drawn with the colour picture and its ring in one step on a canvas, so the picture inside the circle is always the part of the picture that is under it, the two layers of the earlier version were moved apart and the browser showed the picture inside the circle a few frames late
	let ringElement = document.getElementById(`photoRing`)
	let litElement = document.getElementById(`photoLit`)
	let context = ringElement.getContext(`2d`)
	let ratio = ringElement.width / photoViewer.canvasWidth
	let centerX = photo.crop.x * photoViewer.canvasWidth
	let centerY = photo.crop.y * photoViewer.canvasHeight

	context.setTransform(ratio, 0, 0, ratio, 0, 0)
	context.clearRect(0, 0, photoViewer.canvasWidth, photoViewer.canvasHeight)

	if(litElement.complete && litElement.naturalWidth > 0){
		context.save()
		context.beginPath()
		context.arc(centerX, centerY, radius, 0, Math.PI * 2)
		context.clip()
		context.drawImage(litElement, 0, 0, photoViewer.canvasWidth, photoViewer.canvasHeight)
		context.restore()
	}

	context.beginPath()
	context.arc(centerX, centerY, radius + 1.5, 0, Math.PI * 2)
	context.lineWidth = 1
	context.strokeStyle = `rgba(0, 0, 0, .45)`
	context.stroke()
	context.beginPath()
	context.arc(centerX, centerY, radius, 0, Math.PI * 2)
	context.lineWidth = 3
	context.strokeStyle = `#ffffff`
	context.stroke()
}

// The crop is written, and the header picture follows, only when the change is finished, when the pointer is let go or the slider is let go, while it is changing only the circle of the viewer moves, so nothing is saved and nothing else is drawn
function commitPhotoCrop() {
	clearTimeout(photoViewer.saveTimer)

	renderProfileBadge()
	saveData()
}

function startPhotoDrag(event) {
	let photo = getViewerPhoto()

	if(!photo?.isProfile || !isEditMode || event.target.closest(`#photoScaleBox`)){
		return
	}

	event.preventDefault()

	let startX = event.clientX
	let startY = event.clientY
	let startCropX = photo.crop.x
	let startCropY = photo.crop.y
	let canvasElement = document.getElementById(`photoCanvas`)

	canvasElement.setPointerCapture(event.pointerId)
	canvasElement.classList.add(`dragging`)

	let pendingFrame = null
	let moveCircle = (moveEvent) => {
		photo.crop.x = startCropX + (moveEvent.clientX - startX) / photoViewer.canvasWidth
		photo.crop.y = startCropY + (moveEvent.clientY - startY) / photoViewer.canvasHeight

		// One draw for each frame of the screen, however many moves came in
		pendingFrame ??= requestAnimationFrame(() => {
			pendingFrame = null

			layoutPhotoCircle()
		})
	}
	let endDrag = () => {
		if(pendingFrame !== null){
			cancelAnimationFrame(pendingFrame)
			pendingFrame = null
		}

		layoutPhotoCircle()
		commitPhotoCrop()

		canvasElement.classList.remove(`dragging`)
		canvasElement.removeEventListener(`pointermove`, moveCircle)
		canvasElement.removeEventListener(`pointerup`, endDrag)
		canvasElement.removeEventListener(`pointercancel`, endDrag)
	}

	canvasElement.addEventListener(`pointermove`, moveCircle)
	canvasElement.addEventListener(`pointerup`, endDrag)
	canvasElement.addEventListener(`pointercancel`, endDrag)
}

function updatePhotoScale(value) {
	let photo = getViewerPhoto()

	if(!photo?.isProfile || !isEditMode){
		return
	}

	photo.crop.scale = Math.min(Math.max(Number(value) / 100, .1), 1)

	cancelAnimationFrame(photoViewer.scaleFrame)

	photoViewer.scaleFrame = requestAnimationFrame(layoutPhotoCircle)
}

// The source of the photo is saved a moment after the last change in the box, and when the viewer closes or the photo changes
function savePhotoNoteSoon() {
	clearTimeout(photoViewer.noteTimer)

	photoViewer.noteTimer = setTimeout(savePhotoNote, 200)
}

function savePhotoNote() {
	clearTimeout(photoViewer.noteTimer)

	let photo = getViewerPhoto()

	if(!photo || !isEditMode){
		return
	}

	let noteText = document.getElementById(`photoNote`).value.trim()
	let previousNote = photo.note ?? ``

	if(noteText == previousNote){
		return
	}

	let previousEntries = reconcileSourceEntries(previousNote, photo.sourceEntries, photo.sourceAddedAt)

	if(noteText == ``){
		delete photo.note
	} else {
		photo.note = noteText
	}

	writeSourceEntries(photo, stampSourceEntries(previousEntries, noteText, getSourceRenames(document.getElementById(`photoNote`))))

	saveData()
}

function showPhotoAtOffset(offset) {
	savePhotoNote()

	let photos = getViewerPhotos()

	if(photos.length < 2){
		return
	}

	let index = photos.indexOf(getViewerPhoto())

	photoViewer.currentId = photos[(index + offset + photos.length) % photos.length].id

	renderPhotoViewer()
}

// Only one photo of a person is the profile picture, a click on the star of the profile picture takes the star away
function togglePhotoStar() {
	let person = persons[photoViewer.personId]
	let photo = getViewerPhoto()

	if(!photo || !isEditMode){
		return
	}

	let isStarring = photo.isProfile !== true

	for(let otherPhoto of person.photos){
		otherPhoto.isProfile = false
	}

	if(isStarring){
		photo.isProfile = true
		photo.crop = { x : .5, y : .5, scale : .7, ...(photo.crop ?? {}) }
	}

	saveData()
	renderPhotoViewer()
	renderProfileBadge()
}

// Writes the date that is typed under the picture when it is a date, a month needs a year and a day needs a month, an empty box is no date, the photos are put in order again
function updatePhotoDate() {
	let photo = getViewerPhoto()
	let person = persons[photoViewer.personId]

	if(!photo || !isEditMode){
		return
	}

	let dayText = document.getElementById(`photoDay`).value.trim()
	let monthText = document.getElementById(`photoMonth`).value.trim()
	let yearText = document.getElementById(`photoYear`).value.trim()

	for(let elementId of [`photoDay`, `photoMonth`, `photoYear`]){
		document.getElementById(elementId).classList.remove(`invalid`)
	}

	if(yearText != `` && yearText.length < 4){
		return
	}

	let issue = yearText == `` && (monthText != `` || dayText != ``) ? `photoYear` : yearText == `` ? null : getDateIssue(dayText, monthText, yearText) != `` ? `photoYear` : null

	if(issue){
		document.getElementById(issue).classList.add(`invalid`)

		return
	}

	photo.year = yearText == `` ? null : Number(yearText)
	photo.month = yearText == `` || monthText == `` ? null : Number(monthText)
	photo.day = yearText == `` || monthText == `` || dayText == `` ? null : Number(dayText)
	person.photos = sortPhotos(person.photos)

	saveData()

	document.getElementById(`photoCounter`).textContent = `${person.photos.indexOf(photo) + 1} / ${person.photos.length}`
}

// Upload turns Edit Mode on, a picture is only added in Edit Mode, and then the file box opens
function choosePhotoFiles() {
	if(!isEditMode){
		enterEditMode()
	}

	document.getElementById(`photoInput`).click()
}

function readPhotoSize(blob) {
	return new Promise((resolve) => {
		let url = URL.createObjectURL(blob)
		let imageElement = new Image()

		imageElement.onload = () => {
			URL.revokeObjectURL(url)
			resolve({ height : imageElement.naturalHeight, width : imageElement.naturalWidth })
		}
		imageElement.onerror = () => {
			URL.revokeObjectURL(url)
			resolve(null)
		}
		imageElement.src = url
	})
}

// Each chosen image goes into the database and gets a description on the person, the first picture of a person with no profile picture becomes it
async function uploadPhotos(event) {
	let files = [...event.target.files].filter((file) => file.type.startsWith(`image/`))

	event.target.value = ``

	let person = persons[photoViewer.personId]

	if(!person || files.length == 0){
		return
	}

	let firstNewId = null

	for(let file of files){
		let size = await readPhotoSize(file)

		if(!size){
			continue
		}

		let photoId = generatePhotoId()

		try {
			await putPhotoBlob(photoId, file)

			if(!(await getPhotoBlob(photoId))){
				throw new Error(`The browser did not keep it.`)
			}
		} catch(error) {
			window.alert(`The photo could not be stored. ${error.message}`)

			break
		}

		person.photos = [...(person.photos ?? []), {
			id : photoId,
			width : size.width,
			height : size.height,
			day : null,
			month : null,
			year : null,
			isProfile : false,
			crop : { x : .5, y : .5, scale : .7 }
		}]
		firstNewId ??= photoId
	}

	if(!firstNewId){
		return
	}

	if(!getProfilePhoto(person)){
		person.photos.find((photo) => photo.id == firstNewId).isProfile = true
	}

	person.photos = sortPhotos(person.photos)
	photoViewer.currentId = firstNewId

	saveData()
	renderPhotoViewer()
	renderProfileBadge()
}

async function deleteViewerPhoto() {
	let person = persons[photoViewer.personId]
	let photo = getViewerPhoto()

	if(!photo || !isEditMode || !window.confirm(`Delete this photo? It is removed from the gallery for good.`)){
		return
	}

	let photos = person.photos
	let index = photos.indexOf(photo)

	person.photos = photos.filter((otherPhoto) => otherPhoto !== photo)

	if(person.photos.length == 0){
		delete person.photos
	}

	photoViewer.currentId = (person.photos?.[Math.min(index, person.photos.length - 1)] ?? null)?.id ?? null

	saveData()

	try {
		await deletePhotoBlob(photo.id)
	} catch {
		// The picture stays in the database and is shown nowhere
	}

	renderPhotoViewer()
	renderProfileBadge()
}

document.addEventListener(`keydown`, (event) => {
	if(!document.getElementById(`photoDialog`).open || event.target.matches(`input, textarea`)){
		return
	}

	if(event.key == `ArrowLeft`){
		event.preventDefault()
		showPhotoAtOffset(-1)
	} else if(event.key == `ArrowRight`){
		event.preventDefault()
		showPhotoAtOffset(1)
	}
}, true)

window.addEventListener(`resize`, () => {
	if(document.getElementById(`photoDialog`).open){
		layoutPhotoStage()
	}
})

// Edit Mode can be turned on in the viewer by Upload, the viewer draws again so its controls follow
let originalSetEditModeForPhotos = setEditMode

setEditMode = (...editArguments) => {
	originalSetEditModeForPhotos(...editArguments)

	if(document.getElementById(`photoDialog`).open){
		renderPhotoViewer()
	}
}

// The header picture is drawn each time a person is shown
let originalViewPersonForPhotos = viewPerson

viewPerson = (...viewArguments) => {
	let result = originalViewPersonForPhotos(...viewArguments)

	renderProfileBadge()

	return result
}

// Export carries the pictures inside the file, each as a data address, import writes them to the database again
function blobToDataUrl(blob) {
	return new Promise((resolve, reject) => {
		let reader = new FileReader()

		reader.onload = () => resolve(reader.result)
		reader.onerror = () => reject(reader.error)
		reader.readAsDataURL(blob)
	})
}

function dataUrlToBlob(dataUrl) {
	let [header, base64Text] = dataUrl.split(`,`)
	let type = header.match(/^data:([^;,]*)/)?.[1] || `application/octet-stream`
	let binaryText = atob(base64Text)
	let bytes = new Uint8Array(binaryText.length)

	for(let index = 0; index < binaryText.length; index += 1){
		bytes[index] = binaryText.charCodeAt(index)
	}

	return new Blob([bytes], { type : type })
}

// The pictures that the people hold a description of, read from the database, a picture that the database cannot give is read from the address it was shown from, if it was shown, and the ones that cannot be read at all are counted so the export can say so
let lastExportMissingPhotoCount = 0

async function buildExportMedia() {
	let media = {}

	lastExportMissingPhotoCount = 0

	for(let photoId of collectPhotoIds(persons)){
		let blob = await getPhotoBlob(photoId).catch(() => null)

		if(!blob && photoUrlCache.has(photoId)){
			blob = await fetch(photoUrlCache.get(photoId)).then((response) => response.blob()).catch(() => null)
		}

		if(blob){
			media[photoId] = await blobToDataUrl(blob)
		} else {
			lastExportMissingPhotoCount += 1
		}
	}

	return media
}

// Writes the pictures of a file to the database, only the ones that are asked for when a list of ids is given, a picture that cannot be read is skipped
async function writeImportedMedia(media, photoIds = null) {
	if(!isPlainObject(media)){
		return
	}

	for(let [photoId, value] of Object.entries(media)){
		if(photoIds && !photoIds.has(photoId)){
			continue
		}

		try {
			await putPhotoBlob(photoId, typeof value == `string` ? dataUrlToBlob(value) : value)
		} catch {
			// A picture that cannot be written is shown as missing
		}
	}
}

// The export is a zip, the index as index.json and the photos as files in a folder, each file is named by the id of the person, the name, the date of the photo when it has one, and a number when that would be the same name as another, the zip is written here without a library, files are stored as they are, a photo is a compressed picture already, and read here with the browser's own decompression when a zip made by another program is imported
let crc32Table = null

function getCrc32(bytes) {
	if(!crc32Table){
		crc32Table = new Uint32Array(256)

		for(let index = 0; index < 256; index += 1){
			let value = index

			for(let bit = 0; bit < 8; bit += 1){
				value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
			}

			crc32Table[index] = value >>> 0
		}
	}

	let crc = 0xffffffff

	for(let index = 0; index < bytes.length; index += 1){
		crc = crc32Table[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8)
	}

	return (crc ^ 0xffffffff) >>> 0
}

// entries are { name, bytes }, the result is a Blob
function buildZipBlob(entries) {
	let encoder = new TextEncoder()
	let now = new Date()
	let dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)
	let dosDate = (Math.max(now.getFullYear() - 1980, 0) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
	let localParts = []
	let centralParts = []
	let offset = 0

	for(let entry of entries){
		let nameBytes = encoder.encode(entry.name)
		let crc = getCrc32(entry.bytes)
		let localHeader = new DataView(new ArrayBuffer(30))

		localHeader.setUint32(0, 0x04034b50, true)
		localHeader.setUint16(4, 20, true)
		localHeader.setUint16(6, 0x0800, true)
		localHeader.setUint16(8, 0, true)
		localHeader.setUint16(10, dosTime, true)
		localHeader.setUint16(12, dosDate, true)
		localHeader.setUint32(14, crc, true)
		localHeader.setUint32(18, entry.bytes.length, true)
		localHeader.setUint32(22, entry.bytes.length, true)
		localHeader.setUint16(26, nameBytes.length, true)
		localHeader.setUint16(28, 0, true)

		let centralHeader = new DataView(new ArrayBuffer(46))

		centralHeader.setUint32(0, 0x02014b50, true)
		centralHeader.setUint16(4, 20, true)
		centralHeader.setUint16(6, 20, true)
		centralHeader.setUint16(8, 0x0800, true)
		centralHeader.setUint16(10, 0, true)
		centralHeader.setUint16(12, dosTime, true)
		centralHeader.setUint16(14, dosDate, true)
		centralHeader.setUint32(16, crc, true)
		centralHeader.setUint32(20, entry.bytes.length, true)
		centralHeader.setUint32(24, entry.bytes.length, true)
		centralHeader.setUint16(28, nameBytes.length, true)
		centralHeader.setUint32(42, offset, true)

		localParts.push(localHeader.buffer, nameBytes, entry.bytes)
		centralParts.push(centralHeader.buffer, nameBytes)

		offset += 30 + nameBytes.length + entry.bytes.length
	}

	let centralSize = centralParts.reduce((total, part) => total + (part.byteLength ?? part.length), 0)
	let endRecord = new DataView(new ArrayBuffer(22))

	endRecord.setUint32(0, 0x06054b50, true)
	endRecord.setUint16(8, entries.length, true)
	endRecord.setUint16(10, entries.length, true)
	endRecord.setUint32(12, centralSize, true)
	endRecord.setUint32(16, offset, true)

	return new Blob([...localParts, ...centralParts, endRecord.buffer], { type : `application/zip` })
}

// The files of a zip, a Map from the name to { read } where read gives the bytes
function readZipEntries(arrayBuffer) {
	let view = new DataView(arrayBuffer)
	let bytes = new Uint8Array(arrayBuffer)
	let decoder = new TextDecoder()
	let endOffset = -1

	for(let index = arrayBuffer.byteLength - 22; index >= Math.max(0, arrayBuffer.byteLength - 22 - 65535); index -= 1){
		if(view.getUint32(index, true) == 0x06054b50){
			endOffset = index

			break
		}
	}

	if(endOffset == -1){
		throw new Error(`This zip file could not be read.`)
	}

	let entryCount = view.getUint16(endOffset + 10, true)
	let position = view.getUint32(endOffset + 16, true)
	let entries = new Map()

	for(let index = 0; index < entryCount; index += 1){
		if(view.getUint32(position, true) != 0x02014b50){
			throw new Error(`This zip file could not be read.`)
		}

		let method = view.getUint16(position + 10, true)
		let compressedSize = view.getUint32(position + 20, true)
		let nameLength = view.getUint16(position + 28, true)
		let extraLength = view.getUint16(position + 30, true)
		let commentLength = view.getUint16(position + 32, true)
		let localOffset = view.getUint32(position + 42, true)
		let name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength))
		let dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true)

		entries.set(name, {
			read : async () => {
				let storedBytes = bytes.subarray(dataStart, dataStart + compressedSize)

				if(method == 0){
					return storedBytes
				}

				if(method == 8 && typeof DecompressionStream != `undefined`){
					return new Uint8Array(await new Response(new Blob([storedBytes]).stream().pipeThrough(new DecompressionStream(`deflate-raw`))).arrayBuffer())
				}

				throw new Error(`This zip file uses a compression that this browser cannot read.`)
			}
		})

		position += 46 + nameLength + extraLength + commentLength
	}

	return entries
}

let photoFileTypes = {
	avif : `image/avif`,
	bmp : `image/bmp`,
	gif : `image/gif`,
	heic : `image/heic`,
	heif : `image/heif`,
	jpeg : `image/jpeg`,
	jpg : `image/jpeg`,
	png : `image/png`,
	svg : `image/svg+xml`,
	tif : `image/tiff`,
	tiff : `image/tiff`,
	webp : `image/webp`
}

function getPhotoFileExtension(blob) {
	let type = `${blob.type ?? ``}`.toLowerCase()
	let found = Object.entries(photoFileTypes).find(([extension, mimeType]) => mimeType == type && extension != `jpeg` && extension != `tif`)

	return found ? found[0] : type.startsWith(`image/`) ? type.slice(6).replace(/[^a-z0-9]/g, ``) || `img` : `img`
}

// The name of the file of a photo, the id of the person, the name, the date when there is one, and a number when the name is already taken, nothing that a file system does not allow
function buildPhotoFileName(person, personId, photo, blob, usedNames) {
	let cleanText = (text) => `${text}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ``).replace(/'/g, ``).replace(/\s+/g, ` `).trim()
	let nameText = cleanText(getNameLabel(person)) || `Unnamed`
	let dateText = photo.year == null ? `` : [photo.year, photo.month, photo.day].filter((part) => part != null).map((part, index) => index == 0 ? `${part}`.padStart(4, `0`) : `${part}`.padStart(2, `0`)).join(`-`)
	let baseName = [`${personId}`, nameText, dateText].filter((part) => part != ``).join(` - `)
	let extension = getPhotoFileExtension(blob)
	let counter = 1
	let fileName = `photos/${baseName}.${extension}`

	while(usedNames.has(fileName.toLowerCase())){
		counter += 1
		fileName = `photos/${baseName} (${counter}).${extension}`
	}

	usedNames.add(fileName.toLowerCase())

	return fileName
}

// The export, a zip with the index and the photos when any person has a photo, and the index alone as before when none has, the index lists the file of each photo, a photo that the database cannot give is left out and counted so the export can say so
async function exportData() {
	let today = new Date()
	let dateText = `${today.getFullYear()}-${`${today.getMonth() + 1}`.padStart(2, `0`)}-${`${today.getDate()}`.padStart(2, `0`)}`

	try {
		let fileData = copyJson(buildExportData())
		let photoEntries = []
		let usedNames = new Set()
		let missingCount = 0

		for(let [personId, person] of Object.entries(fileData.persons)){
			for(let photo of person.photos ?? []){
				let blob = await getPhotoBlob(photo.id).catch(() => null)

				if(!blob && photoUrlCache.has(photo.id)){
					blob = await fetch(photoUrlCache.get(photo.id)).then((response) => response.blob()).catch(() => null)
				}

				if(!blob){
					missingCount += 1

					continue
				}

				photo.file = buildPhotoFileName(person, personId, photo, blob, usedNames)

				photoEntries.push({
					name : photo.file,
					bytes : new Uint8Array(await blob.arrayBuffer())
				})
			}
		}

		if(missingCount > 0){
			window.alert(`${describeCount(missingCount, `photo is`, `photos are`)} not in the database of this browser, so the file will not hold ${missingCount == 1 ? `its picture` : `their pictures`}.`)
		}

		let indexText = JSON.stringify(fileData, null, `\t`)

		if(photoEntries.length == 0){
			downloadBlob(new Blob([indexText], { type : `application/json` }), `relation-index-${dateText}.json`)
		} else {
			downloadBlob(buildZipBlob([{ name : `index.json`, bytes : new TextEncoder().encode(indexText) }, ...photoEntries]), `relation-index-${dateText}.zip`)
		}

		markExported(today.toISOString())
	} catch(error) {
		window.alert(`The export could not be made. ${error.message}`)
	}
}

// What is chosen to import is a zip made by Export, or an index on its own, an index from before photos has none, and an index with the pictures inside it as data addresses from the first version of photos is read too, in each case the result is the data and the pictures by photo id
async function readImportSource(file) {
	let arrayBuffer = await file.arrayBuffer()
	let firstBytes = new Uint8Array(arrayBuffer, 0, Math.min(4, arrayBuffer.byteLength))
	let mediaBlobs = {}
	let data

	if(firstBytes[0] == 0x50 && firstBytes[1] == 0x4b){
		let entries = readZipEntries(arrayBuffer)
		let indexName = entries.has(`index.json`) ? `index.json` : [...entries.keys()].find((name) => !name.includes(`/`) && name.toLowerCase().endsWith(`.json`))

		if(!indexName){
			throw new Error(`This zip file has no index.json in it.`)
		}

		try {
			data = JSON.parse(new TextDecoder().decode(await entries.get(indexName).read()))
		} catch {
			throw new Error(`The index in this zip file is not valid JSON.`)
		}

		let lowerCaseNames = new Map([...entries.keys()].map((name) => [name.toLowerCase(), name]))

		for(let person of isPlainObject(data?.persons) ? Object.values(data.persons) : []){
			for(let photo of Array.isArray(person?.photos) ? person.photos : []){
				let entryName = typeof photo?.file == `string` ? entries.has(photo.file) ? photo.file : lowerCaseNames.get(photo.file.toLowerCase()) : null

				if(entryName){
					let extension = entryName.split(`.`).pop().toLowerCase()

					mediaBlobs[photo.id] = new Blob([await entries.get(entryName).read()], { type : photoFileTypes[extension] ?? `application/octet-stream` })
				}
			}
		}
	} else {
		try {
			data = JSON.parse(new TextDecoder().decode(arrayBuffer))
		} catch {
			throw new Error(`This file could not be read, it is not a zip or a valid JSON file, only a file made by Export can be imported.`)
		}

		if(isPlainObject(data?.media)){
			for(let [photoId, dataUrl] of Object.entries(data.media)){
				if(typeof dataUrl == `string` && dataUrl.startsWith(`data:`)){
					mediaBlobs[photoId] = dataUrlToBlob(dataUrl)
				}
			}
		}
	}

	validateImportData(data)

	data.mediaBlobs = mediaBlobs

	return data
}
