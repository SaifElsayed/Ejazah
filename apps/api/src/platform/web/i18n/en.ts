// GENERATED from apps/mobile/src/i18n/en.json by scripts/build-web-copy.ts. Do not edit; run `pnpm web-copy:build`.
export const en = {
  web: {
    deleteAccount: {
      beforeAsking:
        'If you have an ongoing enrollment or an ijazah request that is not finished, wait until it ends first, or contact support.',
      brandDone: 'Ijazah · Account deletion',
      brandMark: 'I',
      brandName: 'Ijazah',
      brandSuffix: '· Account deletion',
      code: {
        a11y: {
          digit1: 'First digit',
          digit2: 'Second digit',
          digit3: 'Third digit',
          digit4: 'Fourth digit',
          digit5: 'Fifth digit',
          digit6: 'Sixth digit',
        },
        changeEmail: 'Change email',
        irreversible: 'Deletion cannot be undone and the account cannot be restored.',
        label: 'Code',
        lede: 'We sent a 6-digit code to {email}',
        submit: 'Delete the account permanently',
        title: 'Enter the code',
      },
      codeInvalid: 'The code is wrong or has expired.',
      done: {
        confirmation:
          'A deletion confirmation was sent to {email}. For questions, write to {supportEmail}.',
        ijazahs: 'Your ijazahs stay valid on the verification page by their number.',
        lede: 'Your personal data has been deleted and your upcoming sessions cancelled, and the account cannot be restored.',
        newAccount: 'You can create a new account with the same email at any time.',
        records: 'Payment and session records are kept without your data, as the law requires.',
        title: 'Your account has been deleted',
      },
      email: 'Account email address',
      emailInvalid: 'Enter a valid email address.',
      grace: {
        codeWarning:
          'Once the grace period ends, deletion cannot be undone and the account cannot be restored.',
        confirmation:
          'The account registered with {email} is closed. For questions, write to {supportEmail}.',
        days: 'Days in the grace period: {days}.',
        doneLede:
          'Your account will be deleted permanently when the grace period ends. To cancel the deletion, sign in to the app before then.',
        doneTitle: 'Your account is closed',
        info: 'Your account is closed at once and deleted permanently when the grace period ends. You can cancel the deletion by signing in to the app during it.',
        newAccount:
          'After the final deletion you can create a new account with the same email, unless the account was banned.',
        stepMeta: 'Then the account is closed until the grace period ends',
        submit: 'Delete the account',
        wait: 'We sent a code a moment ago. You can ask for a new code in {wait}.',
      },
      honest: {
        doneLede: 'Your personal data has been deleted, and the account cannot be restored.',
        info: 'Your personal data is deleted at once, and the account cannot be restored.',
        newAccount:
          'You can create a new account with the same email, unless the account was banned.',
      },
      info: 'Your personal data is deleted and your upcoming sessions are cancelled. Your ijazahs stay valid, and payment records are kept without your data as the law requires.',
      lede: 'From the app: Account, then Account settings, then Delete account. If you no longer have the app, request the deletion here.',
      refused: {
        activeEnrollments:
          'You cannot delete your account now because you have ongoing enrollments. You can delete it once they end, or contact support to end them.',
        pendingIjazahRequests:
          'You cannot delete your account now because you have ijazah requests still in progress. You can delete it once Administration has finished them, or contact support.',
      },
      sendCode: 'Send code',
      steps: {
        code: {
          meta: 'then the account is deleted at once',
          title: 'Code and confirmation',
        },
        email: {
          done: 'Code sent',
          meta: 'We send a code to it',
          title: 'Account email',
        },
      },
      title: 'Delete your Ijazah account',
    },
    notFound: {
      text: 'Check the number as printed on the certificate, or scan the QR code again.',
      title: 'No ijazah has this number',
    },
    site: {
      brand: 'Ijazah',
      contact: {
        address: 'Address',
        email: 'Email',
        phone: 'Phone',
        place: 'Giza, Egypt',
        title: 'Contact us',
      },
      hero: {
        get: 'Get the app',
        line1: 'Earn your ijazah',
        line2: 'in the Holy Quran',
        line3: 'with a connected chain',
        store: 'Get the app on Google Play',
        text: 'Recite the Quran to your teacher in live one-to-one sessions, on the ijazah track or the memorisation track. Men learn with a Shaykh, women with a Muallimah.',
      },
      nav: {
        deleteAccount: 'Delete account',
        label: 'Parts of the page',
        privacy: 'Privacy policy',
        refund: 'Cancellation and refunds',
        terms: 'Terms and Conditions',
        tracks: 'The tracks',
      },
      start: 'Start with an assessment',
      tracks: {
        ijazah: {
          picture: 'An example of an ijazah certificate in the Holy Quran with its chain',
          text: 'You recite the whole Quran to a teacher who holds an ijazah, who then requests yours with their chain.',
          title: 'Ijazah track',
        },
        recitation: {
          picture: 'A page of the Mushaf: surahs al-Ikhlas, al-Falaq and an-Nas',
          text: 'You memorise the Quran and recite it to your teacher at your weekly times.',
          title: 'Memorisation track',
        },
        text: 'Sessions of 30, 45 or 60 minutes, starting with an assessment.',
        title: 'Choose your track',
      },
    },
  },
  notifications: {
    push: {
      certificate_name_requested: {
        body: 'An ijazah was requested for you, and your name is needed as it will appear on the certificate. Open the app for the details.',
        title: 'Your name on the certificate',
      },
      programme_offer_received: {
        body: 'Open the app to see the offer before its time runs out.',
        title: 'Your enrollment offer arrived',
      },
      session_teacher_waiting: {
        body: 'Your session has started. Open the app to join.',
        title: 'The Shaykh is waiting for you',
        titleFemale: 'The Muallimah is waiting for you',
      },
      session_student_waiting: {
        body: 'Your session has started. Open the app to join.',
        title: 'Your student is waiting for you',
        titleFemale: 'Your student is waiting for you',
      },
      makeup_proposed: {
        body: 'A make-up session has no time yet. Choose it in the app before the deadline.',
        title: 'Choose the time of your make-up session',
      },
      makeup_booked: {
        body: 'The date and the details are in the app.',
        title: 'A make-up session is booked',
      },
      session_time_changed: {
        body: 'The session was postponed or cancelled. Open the app for the details.',
        title: 'A change to one of your sessions',
      },
      time_request_received: {
        body: 'It is waiting for your answer. Open the app for the details.',
        title: 'A request to change a weekly time',
      },
      renewal_opened: {
        body: 'Pay in the app before the deadline. Your weekly time stays reserved until then.',
        title: 'Your renewal is open',
      },
      programme_offer_requested: {
        body: 'One of your students is waiting for your enrollment offer. Open the app for the details.',
        title: 'Time to send the offer',
      },
      programme_offer_late: {
        body: 'One of your students is still waiting for your enrollment offer. Open the app for the details.',
        title: 'The offer is late',
      },
      cancellation_request_accepted: {
        body: 'The session moved to its new time. Open the app for the details.',
        title: 'Your move request was accepted',
      },
      cancellation_request_declined: {
        body: 'The session stays at its time.',
        title: 'Your move request was declined',
      },
      cancellation_requested: {
        body: 'You are asked to move one of your sessions to another time. Open the app for the details and the time to answer.',
        title: 'A request to move a session',
      },
      payment_confirmed: {
        body: 'Your payment is confirmed. Open the app to see your enrollment.',
        title: 'Payment confirmed',
      },
      payment_expired: {
        body: 'The time to pay ran out before the payment was completed. Open the app to see your booking.',
        title: 'The time to pay ran out',
      },
      payment_failed: {
        body: 'Your payment did not go through. Try again from the app.',
        title: 'Payment failed',
      },
      session_reminder: {
        body: 'Your session is coming up. Open the app to join on time.',
        title: 'Session reminder',
      },
    },
  },
};
