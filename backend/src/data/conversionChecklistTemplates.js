const evaluationScale = [
  { option: 'Always', marks: 2 },
  { option: 'Sometimes', marks: 1 },
  { option: 'Never', marks: 0 },
]

const associateItems = [
  ['1', 1, 'Always be in best of grooming. (Uniform-1, Presentable-2, Hygiene-2)'],
  ['2', 2, 'Able to Prepare section as per MPM-In Flow, Zone wise, Color blocking with correct signages. Check MPM for the section.'],
  ['3', 3, 'Check Ironing of the merchandise, Size wise, price wise ,fit wise display'],
  ['4', 4, 'Is aware of current products fashion and trends in the section going on'],
  ['5-before', 5, 'Stock Found replenished before peak hours'],
  ['5-during', 5, 'Greet-Pro-actively within 5 sec of eye contact & Smile. Greet the guest with Namaste / Namaskar / regional language greeting as they approach the section & proudly announce his/her name.'],
  ['6', 6, 'Understand Customer Need- Asked customer about occasions to undestand needs.'],
  ['7', 7, 'Has assessed customer body type, Gender, age and body color just by observing customer.'],
  ['8', 8, 'Has  probed if any color, fabric or fashion preferences.'],
  ['9', 9, 'Explain Features & Benefit-Has able to suggest atleast 3 options basis above customer needs.'],
  ['10', 10, 'Has able to explain features & benefits of the merchandise suggested with current offers'],
  ['11', 11, 'Did Personal product Presentation and escorted customer to trialroom'],
  ['12', 12, 'Assisted customer to trial room and given size options to save time.'],
  ['13', 13, 'Well aware of one click feature to suggest in case of desired size not availble at store.'],
  ['14', 14, 'Suggest Extra: When customer finally selected the merchandise, he/ she is able to do ensemble selling to compliment him/her with complete look.'],
  ['15', 15, 'Thank the Customer:Ask the customer for any other help and if required assist the customer to billing counter. Thank him or her at last for the wonderfull oppurtunity and request them to visit VMART again'],
  ['16', 16, 'Analyse Pcs sold-Target vs actual achievements before going from the shift'],
]

const fmItems = [
  ['1', 1, 'Start of shift: Report 15 min before shift (Store Opening & Readiness check)', 'Floor readiness check-A brief Walk to check whether closing CAYO done or not. Check People roster and see deployment'],
  ['2', 2, 'Start of shift: (Review Sales Performance of yesterday)', 'Fill Briefing Format'],
  ['3', 3, 'Start of shift: Conduct Team Huddle', 'Conduct Team Huddle, Align team on floor roles-Primary & secondary, Drive Focus Product sales target & lead Reward & Recognition'],
  ['4', 4, 'Non-peak hours:Observe, coach and delegate', 'Take a Detail Floor walk to check-Stock replenishment, Display as per MPM-Size wise, fit wise, price wise & observe deviation in the diary.'],
  ['5', 5, 'Non-peak hours:Requirement portal', 'Checked top missing sizes or products and escalated them to store manager/ asm'],
  ['6', 6, '3. Non-peak coaching by walking around', 'Does an hourly floor walk: picks one touch point and watches two conversations.'],
  ['7', 7, '3. Non-peak hours: coaching by walking around', 'Coaches in four steps: Watch, Spot one thing, Show and try, Check back.'],
  ['8', 8, '3. Non-peak hours: Check Secondary duty progress', 'Non-peak time-Check Secondary Duty(When customer is not on floor)- Tagging, Replenishment of fresh article from box, Cleaning, folding & piling'],
  ['blank-serial', null, 'Non-Peak Hour-Adjust deployement & circulate breaks', 'Ensure staff breaks are circulated to ensure all staff on floor as per deployement during Peak rush'],
  ['14', 14, '4. Peak hours: deploy and sell', 'Check deployment-Top Teammembers on their respective departments'],
  ['15', 15, '4. Peak hours: Observe Touch Points & ensure GUEST model is followed by team', 'Greeting-Pro-actively with Namaste along with shopping basket'],
  ['16', 16, '4. Peak hours: deploy and sell', 'Understand Customer Need- Team members Asked customer about occasions to undestand needs.'],
  ['17', 17, '4. Peak hours: deploy and sell', 'Team Members assessed customer body type, Gender, age and body color just by observing customer.'],
  ['18', 18, '4. Peak hours: deploy and sell', 'Team Has  probed if any color, fabric or fashion preferences.'],
  ['19', 19, '4. Peak hours: deploy and sell', 'Explain Features & Benefit-Team Has able to suggest atleast 3 options basis above customer needs.'],
  ['20', 20, '4. Peak hours: deploy and sell', 'Team Has able to explain features & benefits of the merchandise suggested with current offers'],
  ['21', 21, '4. Peak hours: deploy and sell', 'Team Did Personal product Presentation and escorted customer to trialroom'],
  ['22', 22, '4. Peak hours: deploy and sell', 'Team Assisted customer to trial room and given size options to save time.'],
  ['23', 23, '4. Peak hours: deploy and sell', 'Team Well aware of one click feature to suggest in case of desired size not availble at store.'],
  ['24', 24, '4. Peak hours: deploy and sell', 'Team Suggested Complete look: When customer finally selected the merchandise, he/ she is able to do ensemble selling to compliment him/her with complete look.'],
  ['25', 25, '4. Peak hours: deploy and sell', 'Thank the Customer: Team proactively Asked the customer for any other help and if required assist the customer to billing counter. Thank him or her at last for the wonderfull oppurtunity and request them to visit VMART again'],
  ['26', 26, '5. Mid-shift huddle', 'Held a mid-shift huddle of about 5 minutes: with VMART War Cry.'],
  ['27', 27, '6. Follow-up through the day', 'Checked the Task Update and Observation shared'],
  ['28', 28, '6. Follow-up through the day', 'Has coached at least 3 associates in the last week.'],
  ['29', 29, '6. Follow-up through the day', 'Recognises good work by name, in front of the team.'],
  ['30', 30, '7. End of day review', 'Checked any wooqer task pending, and Review shift wise task delegation update. End-of-day update Store Manager on Target vs Achievements'],
]

function item([itemKey, originalSerial, wording], order) {
  return { itemKey, originalSerial, order, wording, hasRemarks: true }
}

function fmItem([itemKey, originalSerial, diloSlot, wording], order) {
  return { itemKey, originalSerial, order, diloSlot, wording, hasRemarks: true }
}

export const conversionChecklistTemplates = [
  {
    code: 'conversion-associate-v1',
    program: 'conversion',
    designation: 'associate',
    version: 1,
    status: 'published',
    title: 'On the Job Checklist-Floor Staff-GUEST Model',
    sourceSheet: 'Conversion Champ OJT',
    sourceColumns: ['S.No', 'Observation', 'Yes', 'No', 'Ratings (1-5)', 'Remarks'],
    evaluatorFields: [],
    sections: [
      { name: 'Before Shift', order: 1, items: associateItems.slice(0, 5).map((entry, index) => item(entry, index + 1)) },
      { name: 'During Shift', order: 2, items: associateItems.slice(5, 16).map((entry, index) => item(entry, index + 1)) },
      { name: 'Post Shift', order: 3, items: associateItems.slice(16).map((entry, index) => item(entry, index + 1)) },
    ],
    items: [],
    evaluationScale,
    maxMarksPerObservation: 2,
    passThresholdPercentage: 80,
    marksVisibleToLearner: false,
    scoredObservationCountConfirmed: true,
  },
  {
    code: 'conversion-floor-manager-v1',
    program: 'conversion',
    designation: 'floor_manager',
    version: 1,
    status: 'published',
    title: 'DILO Evaluation Checklist (for the evaluator)',
    sourceSheet: 'FM-Conversion Coach OJT',
    sourceColumns: ['#', 'DILO slot', 'What the FM must do', 'Score (0 / 1 / 2)', 'Remarks (what you saw)'],
    evaluatorFields: ['FM name', 'Store', 'Evaluator', 'Date of evaluation'],
    sections: [],
    items: fmItems.map((entry, index) => fmItem(entry, index + 1)),
    evaluationScale,
    maxMarksPerObservation: 2,
    passThresholdPercentage: 80,
    marksVisibleToLearner: false,
    scoredObservationCountConfirmed: true,
  },
]
