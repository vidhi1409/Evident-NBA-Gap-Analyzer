"""Curated synthetic document corpus for the evidence classifier.

IMPORTANT: These are synthetic, author-written template sentences. They are not real
institutional documents. The training split is used to fit the TF-IDF + logistic
regression model, and the held-out split (disjoint wording) is used for evaluation.
Metrics therefore describe performance on this small synthetic corpus only and must
not be presented as accuracy on real college evidence.
"""
from __future__ import annotations

# Each item: (criterion_code, category, text)
TRAIN_SAMPLES: list[tuple[str, str, str]] = [
    # C1 — Vision, Mission and PEOs
    ("C1", "Policy document", "Institutional vision and mission statements approved by the governing body and displayed across departments."),
    ("C1", "Policy document", "Program Educational Objectives defined with stakeholder consultation involving faculty students alumni and industry."),
    ("C1", "Policy document", "Deployment of vision mission and PEOs through academic calendar and attainment review minutes."),
    ("C1", "Policy document", "Board of Studies minutes recording review of programme educational objectives and graduate attributes."),
    ("C1", "Policy document", "Vision mission PEO communication plan and stakeholder feedback summary for the institute."),
    ("C1", "Policy document", "Approved PEO statements with consistency matrix mapping to mission and programme outcomes."),
    # C2 — Curriculum and Teaching-Learning
    ("C2", "Course file", "Course curriculum syllabus with contemporary content and gap identification against model curriculum."),
    ("C2", "Course file", "Teaching plan lesson plan and course file with unit wise lecture schedule for the semester."),
    ("C2", "Course file", "Laboratory manual experiment list and practice sessions for computer engineering course."),
    ("C2", "Course file", "Course outcomes and curriculum delivery plan with content beyond syllabus and industry visit records."),
    ("C2", "Course file", "Weekly teaching diary, lesson plan, assignment sheets and tutorial practice record."),
    ("C2", "Course file", "Syllabus revision workshop report and curriculum enrichment with emerging technology topics."),
    # C3 — Course Outcomes and Program Outcomes
    ("C3", "Attainment sheet", "Course Outcomes and Program Outcomes CO PO PSO mapping matrix with correlation levels."),
    ("C3", "Attainment sheet", "CO attainment calculations for Semester 4 using internal and external assessment tools."),
    ("C3", "Attainment sheet", "PO attainment and PSO attainment summary computed from CO attainment results."),
    ("C3", "Attainment sheet", "CO-PO-PSO attainment sheet with target percentage and gap analysis for the academic year."),
    ("C3", "Attainment sheet", "Program Outcomes attainment report and Course Outcomes evaluation matrix."),
    ("C3", "Attainment sheet", "CO attainment calculation workbook with assessment mapping and attainment target."),
    # C4 — Students' Performance
    ("C4", "Student record", "Students performance report covering enrolment profile, academic performance and progression."),
    ("C4", "Student record", "Examination results register with student marks, grades and semester progression records."),
    ("C4", "Student record", "Student placement records, internship certificates and co-curricular achievement documents."),
    ("C4", "Student record", "Department student attendance and academic performance analysis for the academic year."),
    ("C4", "Student record", "Enrolment data, dropout analysis, student results and campus placement offers."),
    ("C4", "Student record", "Student progression to higher studies and achievement records with supporting certificates."),
    # C5 — Faculty Information and Contributions
    ("C5", "Faculty record", "Faculty qualification and appointment records with verified certificates and service records."),
    ("C5", "Faculty record", "Faculty Information and Contributions matrix including FDP participation and publications."),
    ("C5", "Faculty record", "Faculty development records, faculty appraisal forms and contribution to teaching learning."),
    ("C5", "Faculty record", "Appointment letters and qualification details of faculty members in the department."),
    ("C5", "Faculty record", "Faculty appraisal report with research publications, patents and professional development."),
    ("C5", "Faculty record", "Faculty roster with designation qualification date of joining and FDP records."),
    # C6 — Facilities and Technical Support
    ("C6", "Laboratory record", "Laboratory inventory, equipment register and utilisation logs for computer laboratory."),
    ("C6", "Laboratory record", "Calibration certificates, preventive maintenance records and safety audit report."),
    ("C6", "Laboratory record", "Laboratory manuals, technical assistance records and learning resource availability."),
    ("C6", "Laboratory record", "Computer lab inventory with hardware specifications, software licenses and lab utilisation."),
    ("C6", "Laboratory record", "Equipment maintenance register, calibration schedule and fire safety equipment check."),
    ("C6", "Laboratory record", "Facilities and technical support report listing labs, equipment and support staff."),
    # C7 — Continuous Improvement
    ("C7", "Policy document", "Continuous improvement plan with improvement planning and implementation evidence."),
    ("C7", "Policy document", "Action taken report on student feedback and effectiveness review of corrective actions."),
    ("C7", "Policy document", "Quality improvement initiatives documented with implementation evidence and review outcomes."),
    ("C7", "Policy document", "Annual improvement plan, gap closure tracking and effectiveness review minutes."),
    ("C7", "Policy document", "Continuous improvement records showing identified gaps, actions implemented and results."),
    ("C7", "Policy document", "Internal review report measuring effectiveness of improvement actions across departments."),
    # C8 — Student Support Systems
    ("C8", "Policy document", "Student feedback mechanism, mentoring and counselling records with action taken reports."),
    ("C8", "Policy document", "Grievance redressal committee minutes and student welfare support schemes."),
    ("C8", "Policy document", "Mentoring records, counselling sessions and student grievance resolution register."),
    ("C8", "Policy document", "Student support services including scholarship facilitation, welfare and feedback analysis."),
    ("C8", "Policy document", "Grievance and welfare mechanisms with complaint log and resolution timeline."),
    ("C8", "Policy document", "Student feedback survey results and mentoring action plan for the department."),
    # C9 — Governance, Institutional Support and Financial Resources
    ("C9", "Policy document", "Governance and leadership records, governing body minutes and institutional strategic plan."),
    ("C9", "Policy document", "Budget allocation, financial management statements and audited expenditure records."),
    ("C9", "Policy document", "Internal quality assurance cell report with institutional support and resource mobilisation."),
    ("C9", "Policy document", "Annual budget plan, purchase records and transparent financial management procedures."),
    ("C9", "Policy document", "Institutional governance policies, leadership responsibilities and IQAC audit records."),
    ("C9", "Policy document", "Financial resources statement with budget utilisation and internal quality assurance review."),
]

HELDOUT_SAMPLES: list[tuple[str, str, str]] = [
    ("C1", "Policy document", "Vision and mission deployment review: PEO attainment review and stakeholder consultation feedback."),
    ("C1", "Policy document", "Programme educational objectives handbook with approved statements and communication records."),
    ("C1", "Policy document", "Institute governing council approval of vision mission and program educational objectives."),
    ("C2", "Course file", "Semester teaching plan, lesson plan, unit wise course file and laboratory manual verification."),
    ("C2", "Course file", "Curriculum delivery record with syllabus coverage, contemporary topics and tutorial practice."),
    ("C2", "Course file", "Course committee report on content beyond syllabus and teaching-learning process improvements."),
    ("C3", "Attainment sheet", "CO PO attainment register: CO-PO-PSO mapping matrix and PO PSO attainment calculations."),
    ("C3", "Attainment sheet", "CO attainment calculation sheet with assessment tools, target 60 percent and PSO mapping."),
    ("C3", "Attainment sheet", "Course Outcomes and Program Outcomes attainment summary for semester four academic year 2025-26."),
    ("C4", "Student record", "Student academic performance, examination results, attendance and placement dossier."),
    ("C4", "Student record", "Enrolment profile, progression to higher studies and student achievement register."),
    ("C4", "Student record", "Department placement and internship data with co-curricular student achievements."),
    ("C5", "Faculty record", "Faculty appointment letters, qualification certificates and faculty development participation records."),
    ("C5", "Faculty record", "Faculty Information and Contributions: appraisal forms, publications and FDP records."),
    ("C5", "Faculty record", "Department faculty roster with designations, qualifications and service record verification."),
    ("C6", "Laboratory record", "Laboratory utilisation log, equipment inventory, calibration certificate and maintenance register."),
    ("C6", "Laboratory record", "Lab safety audit, technical support staff record and software license inventory."),
    ("C6", "Laboratory record", "Computer engineering laboratory facilities report with equipment and scheduled maintenance."),
    ("C7", "Policy document", "Continuous improvement effectiveness review with improvement plan and action taken report."),
    ("C7", "Policy document", "Quality improvement implementation evidence and corrective action review minutes."),
    ("C7", "Policy document", "Gap closure tracking report demonstrating continuous improvement and effectiveness."),
    ("C8", "Policy document", "Student mentoring and counselling register, grievance resolution and welfare scheme records."),
    ("C8", "Policy document", "Student feedback action taken report and grievance redressal committee meeting minutes."),
    ("C8", "Policy document", "Student support system review with scholarship, welfare and counselling documentation."),
    ("C9", "Policy document", "Governance leadership review, budget statements and financial management audit report."),
    ("C9", "Policy document", "Internal quality assurance report with institutional support and budget utilisation."),
    ("C9", "Policy document", "Governing body minutes, strategic plan and transparent financial resource records."),
]
